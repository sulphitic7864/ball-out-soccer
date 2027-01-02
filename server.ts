import dotenv from 'dotenv';
import express from 'express';
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import nodemailer from 'nodemailer';
import Stripe from 'stripe';
import type {
  BrandConfig,
  ChampionsCupConfig,
  CompetitionStructure,
  FreeAgentFriendInvite,
  League,
  LeagueDatabase,
  LeagueDivision,
  PublicRosterOpening,
  SubBoardEntry,
  HostingPlan,
  HostPerk,
  HostSetupProfile,
  HostingSubscription,
  HostingAddon,
  HostingPromoCode,
  Match,
  MatchEvent,
  MatchScoreProposal,
  OnCallHandoff,
  OnCallRotationHistoryEntry,
  OnCallSwapRequest,
  MatchPressConference,
  MatchReaction,
  Partner,
  Player,
  PromoCode,
  RideRequest,
  StaffMember,
  SupportTicket,
  SubRequest,
  Team,
  TeamAchievement,
  TeamInvite,
  TeamRosterOpening,
  TeamStandbyEntry,
  TransferOrLoanRequest,
  Venue,
  WaitlistEntry,
  HostingFeature,
  LinkLeagueOffering,
  PlatformFeeAddonSubscription,
  SuperAdminAuditEntry,
  HostSport,
} from './src/types.ts';
import {
  checkDivisionGenderEligibility,
  computeChampionsCupSeeds,
  evaluateTeamRosterAddition,
  generateAutoScaledCupMatches,
  isPickupTournamentFormat,
  MATCH_OF_NIGHT_HYPE_THRESHOLD,
} from './src/utils/leagueHelpers.ts';
import { HOSTING_LAYOUTS, HOSTING_PLAN_TIER_DETAILS } from './src/utils/hostingPlanTiers.ts';
import {
  DEFAULT_HOSTING_ADDONS,
  DEFAULT_HOSTING_FEATURES,
  DEFAULT_HOSTING_PLANS,
  DEFAULT_LINK_LEAGUE_OFFERING,
  DEFAULT_PLATFORM_FEE_ADDON_OFFER,
} from './src/utils/hostingPlanTiers.ts';
import { DEFAULT_WHAT_ARE_WE_COPY } from './src/utils/whatAreWeCopy.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const LOCAL_EMAIL_VERIFICATION_FALLBACK = process.env.npm_lifecycle_event === 'dev';
const configuredDatabaseHost = (process.env.DB_HOST || '').trim().toLowerCase();
const allowsPasswordlessLocalDatabase =
  process.env.NODE_ENV !== 'production' &&
  ['localhost', '127.0.0.1', '::1'].includes(configuredDatabaseHost);
const MARIADB_CONFIGURED = Boolean(
  process.env.DB_HOST?.trim() &&
    process.env.DB_NAME?.trim() &&
    process.env.DB_USER?.trim() &&
    (process.env.DB_PASSWORD || allowsPasswordlessLocalDatabase)
);
const MARIADB_TABLE = 'ball_out_state';
const AUTH_COOKIE_NAME = 'ball_out_session';
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
const AUTH_SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const REGISTRATION_SAFETY_ACKNOWLEDGEMENT_VERSION = '2026-12-24';

let mariaDbPool: Pool | undefined;
let mariaDbWritePending = false;
let smtpTransporter: import('nodemailer').Transporter | undefined;

const MARKET_COOLDOWN_MS = 72 * 60 * 60 * 1000;
const LIFELINE_COOLDOWN_MS = 72 * 60 * 60 * 1000;

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

function isValidHostingPromoTerm(value: unknown): boolean {
  const months = Number(value);
  return Number.isInteger(months) && months >= 1 && months <= 24;
}

function hostingTermExpiry(start: Date, months: number): string {
  const expiry = new Date(start);
  const dayOfMonth = expiry.getUTCDate();
  expiry.setUTCDate(1);
  expiry.setUTCMonth(expiry.getUTCMonth() + months);
  const lastDayOfMonth = new Date(Date.UTC(
    expiry.getUTCFullYear(),
    expiry.getUTCMonth() + 1,
    0
  )).getUTCDate();
  expiry.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth));
  expiry.setUTCHours(23, 59, 59, 999);
  return expiry.toISOString();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

function isValidLeagueImageUrl(value: string): boolean {
  const imageUrl = value.trim();
  if (!imageUrl) return true;
  if (imageUrl.startsWith('/') && !imageUrl.startsWith('//')) {
    return !imageUrl.split(/[?#]/, 1)[0].split('/').includes('..');
  }
  try {
    const url = new URL(imageUrl);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidPublicContactEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidPublicHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const IMAGE_FILE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
};

function getImageFileExtension(mimeType: string, file: Buffer): string | null {
  const extension = IMAGE_FILE_EXTENSIONS[mimeType];
  const validSignature =
    mimeType === 'image/jpeg'
      ? file.length >= 3 && file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff
      : mimeType === 'image/png'
        ? file.length >= 8 && file.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : mimeType === 'image/webp'
          ? file.length >= 12 &&
            file.toString('ascii', 0, 4) === 'RIFF' &&
            file.toString('ascii', 8, 12) === 'WEBP'
          : mimeType === 'image/gif'
            ? file.length >= 6 && ['GIF87a', 'GIF89a'].includes(file.toString('ascii', 0, 6))
            : mimeType === 'image/avif'
              ? file.length >= 12 &&
                file.toString('ascii', 4, 8) === 'ftyp' &&
                ['avif', 'avis'].includes(file.toString('ascii', 8, 12))
              : mimeType === 'image/bmp'
                ? file.length >= 2 && file[0] === 0x42 && file[1] === 0x4d
                : false;
  return extension && validSignature ? extension : null;
}

async function saveImageUpload(directory: string, file: Buffer, extension: string): Promise<string> {
  const filename = `${randomBytes(16).toString('hex')}.${extension}`;
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, filename), file, { flag: 'wx' });
  return `/uploads/${filename}`;
}

function isValidPdfDocument(file: Buffer): boolean {
  return (
    file.length >= 12 &&
    file.subarray(0, 5).toString('ascii') === '%PDF-' &&
    file.subarray(Math.max(0, file.length - 1024)).includes(Buffer.from('%%EOF'))
  );
}

async function saveWaiverUpload(directory: string, file: Buffer): Promise<string> {
  const filename = `${randomBytes(16).toString('hex')}.pdf`;
  const waiverDirectory = path.join(directory, 'waivers');
  await mkdir(waiverDirectory, { recursive: true });
  await writeFile(path.join(waiverDirectory, filename), file, { flag: 'wx' });
  return `/uploads/waivers/${filename}`;
}

function isValidCommunityImageUrl(value: string): boolean {
  return /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp|gif|avif|bmp)$/.test(value);
}

function isValidWaiverDocumentUrl(value: string): boolean {
  return /^\/uploads\/waivers\/[a-f0-9]{32}\.pdf$/.test(value);
}

function markTeamRosterChanged(team: Team, changedAt = new Date().toISOString()): void {
  team.rosterRevision = (team.rosterRevision ?? 0) + 1;
  team.rosterChemistrySince = changedAt;
}

function getBoardObjective(rank: number): { title: string; description: string; badge: string } {
  if (rank <= 3) {
    return {
      title: 'Champions Standard',
      description: 'Win your match to maintain the top-three standard.',
      badge: 'Champions Standard',
    };
  }
  if (rank >= 8) {
    return {
      title: 'Climb the Table',
      description: 'Score at least one goal to start climbing the table.',
      badge: 'Comeback Crew',
    };
  }
  return {
    title: 'Build Momentum',
    description: 'Earn at least one point with a draw or win.',
    badge: 'Momentum Maker',
  };
}

function createDefaultHostingPlans(): HostingPlan[] {
  return DEFAULT_HOSTING_PLANS.map((plan) => ({ ...plan, features: [...plan.features] }));
}

function createDefaultHostingFeatures(): HostingFeature[] {
  return DEFAULT_HOSTING_FEATURES.map((feature) => ({
    ...feature,
    planIds: [...feature.planIds],
  }));
}

function createEmptyDatabase(): LeagueDatabase {
  const brand: BrandConfig = {
    siteName: 'Ball Out Soccer',
    tagline: 'Find your team. Play your game. Ball out.',
    aboutText:
      'Adult soccer leagues and tournaments for every level. Find your next game, bring your squad, and follow every fixture, table, and result in one place.',
    rulesSummary:
      'Mandatory digital liability waiver required before kickoff. Permanent transfers are 1-for-1 swaps only. 4-game loans lock players from playing for their parent club for 4 matches. Playoff rosters require minimum regular-season appearances (anti-ringer rule).',
    supportEmail: 'lifeis2fresh@gmail.com',
    primaryColor: '#10B981',
    accentColor: '#F59E0B',
    bannerEnabled: true,
    bannerText: 'Your next season starts here — find a league, bring your team, and get ready to play.',
    bannerAudience: 'everyone',
    whatAreWeCopy: DEFAULT_WHAT_ARE_WE_COPY,

  };

  const cities: string[] = [];
  const venues: Venue[] = [];
  const leagues: League[] = [];
  const teams: Team[] = [];
  const players: Player[] = [];
  const matches: Match[] = [];
  const transfers: TransferOrLoanRequest[] = [];
  const doneDeals: LeagueDatabase['doneDeals'] = [];

  const staff: StaffMember[] = [];

  const partners: Partner[] = [];
  const promoCodes: PromoCode[] = [];

  const waitlist: LeagueDatabase['waitlist'] = [];
  const rides: RideRequest[] = [];
  const teamMessages: LeagueDatabase['teamMessages'] = [];
  const directMessages: LeagueDatabase['directMessages'] = [];
  const rsvps: LeagueDatabase['rsvps'] = [];
  const polls: LeagueDatabase['polls'] = [];
  const newsPosts: LeagueDatabase['newsPosts'] = [];
  const opponentMessages: LeagueDatabase['opponentMessages'] = [];
  const subRequests: SubRequest[] = [];
  const motmVotes: LeagueDatabase['motmVotes'] = [];
  const rosterOpenings: TeamRosterOpening[] = [];
  const pressConferences: MatchPressConference[] = [];
  const matchReactions: MatchReaction[] = [];
  const teamAchievements: TeamAchievement[] = [];

  const championsCup: ChampionsCupConfig = {
    id: 'cup_coed_2026',
    name: 'Co-Ed Champion of Champions Super Cup',
    seasonLabel: 'Inaugural Season',
    enabled: true,
    linkedLeagueIds: [],
    bonusPrizeText: '$1,500 Bonus Cash Pot + Free Next Season Entry',
    minFemaleOnField: 2,
    enforceGenderRatio: true,
    lockRostersToRegularSeason: true,
    minRegularSeasonGames: 2,
    matches: [],
  };

  const teamInvites: TeamInvite[] = [];
  const freeAgentInvites: FreeAgentFriendInvite[] = [];

  return {
    brand,
    hostingPlans: createDefaultHostingPlans(),
    hostingFeatures: createDefaultHostingFeatures(),
    hostingFeatureSubscriptions: [],
    hostingAddons: DEFAULT_HOSTING_ADDONS,
    hostingPromoCodes: [],
    hostingConversionEvents: [],
    hostingSubscriptions: [],
    linkLeagueOffering: { ...DEFAULT_LINK_LEAGUE_OFFERING },
    leagueLinkSubscriptions: [],
    platformFeeAddonOffer: { ...DEFAULT_PLATFORM_FEE_ADDON_OFFER },
    platformFeeAddonSubscriptions: [],
    hostProfiles: [],
    hostPerks: [],
    superAdminAuditLog: [],
    cities,
    venues,
    leagues,
    teams,
    players,
    matches,
    transfers,
    doneDeals,
    staff,
    partners,
    promoCodes,
    waitlist,
    rides,
    teamMessages,
    directMessages,
    supportTickets: [],
    rsvps,
    polls,
    newsPosts,
    communityFollows: [],
    opponentMessages,
    mutedPlayerIds: [],
    subRequests,
    motmVotes,
    championsCup,
    teamInvites,
    freeAgentInvites,
    rosterOpenings,
    pressConferences,
    matchReactions,
    teamAchievements,
    schemaVersion: 7,
    communityRetentionDays: 0,
    communityPostingMode: 'everyone',
  };
}

function saveDatabase(db: LeagueDatabase): void {
  if (!MARIADB_CONFIGURED) {
    throw new Error('MariaDB is required to save application data.');
  }
  mariaDbWritePending = true;
}

interface StateRow extends RowDataPacket {
  payload: string;
}

function getMariaDbPool(): Pool {
  if (!MARIADB_CONFIGURED) {
    throw new Error('DB_HOST, DB_NAME, DB_USER, and DB_PASSWORD must be configured for MariaDB.');
  }
  if (!mariaDbPool) {
    mariaDbPool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      timezone: 'Z',
      charset: 'utf8mb4',
    });
  }
  return mariaDbPool;
}

function normalizeLeagueDatabase(state: LeagueDatabase): LeagueDatabase {
  const savedPlans = Array.isArray(state.hostingPlans) ? state.hostingPlans : [];
  const defaultPlans = createDefaultHostingPlans();
  const defaultPlansById = new Map(defaultPlans.map((plan) => [plan.id, plan]));
  const legacyPlanNames: Record<HostingPlan['id'], string> = {
    starter: 'Starter',
    league: 'League',
    club: 'Club',
  };
  const hasLegacyUnpricedDefaults =
    (state.schemaVersion || 0) < 5 &&
    savedPlans.length === 3 &&
    savedPlans.every(
      (plan) =>
        plan.name === legacyPlanNames[plan.id] &&
        plan.monthlyPriceCad === null &&
        plan.perSeasonPriceCad === null &&
        plan.perEventPriceCad === null
    );
  state.hostingPlans =
    savedPlans.length === 0 || hasLegacyUnpricedDefaults
      ? defaultPlans
      : savedPlans.map((plan) => {
          const defaults = defaultPlansById.get(plan.id);
          if (!defaults) return plan;
          return {
            ...plan,
            name: plan.name === legacyPlanNames[plan.id] ? defaults.name : plan.name,
            monthlyPriceCad:
              plan.monthlyPriceCad === undefined ? defaults.monthlyPriceCad : plan.monthlyPriceCad,
            perSeasonPriceCad:
              plan.perSeasonPriceCad === undefined ? defaults.perSeasonPriceCad : plan.perSeasonPriceCad,
            perEventPriceCad:
              plan.perEventPriceCad === undefined ? defaults.perEventPriceCad : plan.perEventPriceCad,
            promoPriceCad:
              plan.promoPriceCad === undefined ? defaults.promoPriceCad : plan.promoPriceCad,
            promoPurchaseTermMonths:
              plan.promoPurchaseTermMonths === undefined
                ? defaults.promoPurchaseTermMonths
                : plan.promoPurchaseTermMonths,
            promoTargetPlanId:
              plan.promoTargetPlanId === undefined ? defaults.promoTargetPlanId : plan.promoTargetPlanId,
            promoTermMonths:
              plan.promoTermMonths === undefined ? defaults.promoTermMonths : plan.promoTermMonths,
            featureIds: Array.isArray(plan.featureIds) ? plan.featureIds : defaults.featureIds,
            maxEvents: plan.maxEvents ?? defaults.maxEvents,
            maxTeams: plan.maxTeams ?? defaults.maxTeams,
            maxPlayers: plan.maxPlayers ?? defaults.maxPlayers,
            platformFeePercent:
              Number.isFinite(Number(plan.platformFeePercent)) &&
              Number(plan.platformFeePercent) >= 0 &&
              Number(plan.platformFeePercent) <= 100
                ? Number(plan.platformFeePercent)
                : defaults.platformFeePercent,
            platformFee:
              Number.isFinite(Number(plan.platformFeePercent)) &&
              Number(plan.platformFeePercent) >= 0 &&
              Number(plan.platformFeePercent) <= 100
                ? `${Number(plan.platformFeePercent)}%`
                : defaults.platformFee,
            uiLayouts: plan.uiLayouts ?? defaults.uiLayouts,
            annualPerk: plan.annualPerk ?? defaults.annualPerk,
          };
        });
  const savedFeatures = Array.isArray(state.hostingFeatures) ? state.hostingFeatures : [];
  const savedFeatureIds = new Set(savedFeatures.map((feature) => feature.id));
  state.hostingFeatures = [
    ...savedFeatures,
    ...createDefaultHostingFeatures().filter((feature) => !savedFeatureIds.has(feature.id)),
  ];
  const savedWhatAreWeCopy = state.brand.whatAreWeCopy || {};
  const supportEmail =
    typeof state.brand.supportEmail === 'string' ? state.brand.supportEmail.trim() : '';
  state.brand.supportEmail = isValidPublicContactEmail(supportEmail)
    ? supportEmail
    : 'lifeis2fresh@gmail.com';
  state.brand.whatAreWeCopy = Object.fromEntries(
    Object.entries(DEFAULT_WHAT_ARE_WE_COPY).map(([key, fallback]) => [
      key,
      typeof savedWhatAreWeCopy[key] === 'string' ? savedWhatAreWeCopy[key] : fallback,
    ])
  );
  state.hostingAddons = Array.isArray(state.hostingAddons) ? state.hostingAddons : DEFAULT_HOSTING_ADDONS;
  state.linkLeagueOffering = {
    ...DEFAULT_LINK_LEAGUE_OFFERING,
    ...(state.linkLeagueOffering || {}),
  };
  state.platformFeeAddonOffer = {
    ...DEFAULT_PLATFORM_FEE_ADDON_OFFER,
    ...(state.platformFeeAddonOffer || {}),
  };
  state.platformFeeAddonSubscriptions = Array.isArray(state.platformFeeAddonSubscriptions)
    ? state.platformFeeAddonSubscriptions
    : [];
  state.leagueLinkSubscriptions = Array.isArray(state.leagueLinkSubscriptions)
    ? state.leagueLinkSubscriptions
    : [];
  state.hostingFeatureSubscriptions = Array.isArray(state.hostingFeatureSubscriptions)
    ? state.hostingFeatureSubscriptions
    : [];
  state.hostingPromoCodes = Array.isArray(state.hostingPromoCodes)
    ? state.hostingPromoCodes.map((promo) => ({
        ...promo,
        redeemedByUserIds: Array.isArray(promo.redeemedByUserIds) ? promo.redeemedByUserIds : [],
      }))
    : [];
  state.hostingConversionEvents = Array.isArray(state.hostingConversionEvents)
    ? state.hostingConversionEvents
    : [];
  state.hostingSubscriptions = Array.isArray(state.hostingSubscriptions)
    ? state.hostingSubscriptions
    : [];
  state.hostProfiles = Array.isArray(state.hostProfiles) ? state.hostProfiles : [];
  state.superAdminAuditLog = Array.isArray(state.superAdminAuditLog)
    ? state.superAdminAuditLog
    : [];
  state.hostPerks = Array.isArray(state.hostPerks) ? state.hostPerks : [];
  state.brand.bannerAudience =
    state.brand.bannerAudience === 'hosts' || state.brand.bannerAudience === 'players'
      ? state.brand.bannerAudience
      : 'everyone';
  state.hostPerks = Array.isArray(state.hostPerks) ? state.hostPerks : [];
  state.supportTickets = Array.isArray(state.supportTickets) ? state.supportTickets : [];
  delete (state.brand as BrandConfig & { adminPin?: string }).adminPin;
  state.leagues = (state.leagues || []).map((league) => {
    const defaultMinimum =
      league.format === '5v5' ? 5 : league.format === '6v6' ? 6 : league.format === '11v11' ? 11 : 7;
    const storedMinimum = Number(league.minPlayersToConfirm);
    return {
      ...league,
      minPlayersToConfirm: Math.max(
        0,
        Math.floor(Number.isFinite(storedMinimum) ? storedMinimum : defaultMinimum)
      ),
    };
  });
  state.teams = (state.teams || []).map((team) => {
    const league = state.leagues.find((entry) => entry.id === team.leagueId);
    if (!league) return team;
    const minimumRoster = Math.max(1, league.minPlayersToConfirm || 1);
    const rosterCount = (state.players || []).filter((player) => player.teamId === team.id).length;
    const totalFee = Math.max(0, Number(team.totalFee) || 0);
    const amountPaid = Math.max(0, Number(team.amountPaid) || 0);
    return {
      ...team,
      isConfirmed: rosterCount >= minimumRoster && amountPaid >= totalFee,
    };
  });
  state.stripeProcessedEventIds = state.stripeProcessedEventIds || [];
  state.newsPosts = state.newsPosts || [];
  state.communityFollows = Array.isArray(state.communityFollows) ? state.communityFollows : [];
  if (state.communityRetentionDays !== 7 && state.communityRetentionDays !== 14) {
    state.communityRetentionDays = 0;
  }
  if (state.communityPostingMode !== 'admin-only') {
    state.communityPostingMode = 'everyone';
  }
  return state;
}

async function ensureMariaDbSchema(pool: Pool): Promise<void> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ${MARIADB_TABLE} (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      payload LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_users (
      id CHAR(36) NOT NULL PRIMARY KEY,
      email VARCHAR(254) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      email_verified_at DATETIME NULL,
      verification_code_hash CHAR(64) NULL,
      verification_expires_at DATETIME NULL,
      verification_sent_at DATETIME NULL,
      verification_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      login_failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      login_locked_until DATETIME NULL,
      role VARCHAR(16) NOT NULL DEFAULT 'user',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `ALTER TABLE ball_out_users
     ADD COLUMN IF NOT EXISTS admin_password_hash VARCHAR(255) NULL`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_auth_sessions (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_auth_sessions_user_id (user_id),
      INDEX idx_auth_sessions_expires_at (expires_at),
      CONSTRAINT fk_ball_out_auth_sessions_user
        FOREIGN KEY (user_id) REFERENCES ball_out_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_admin_auth_sessions (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_admin_auth_sessions_user_id (user_id),
      INDEX idx_admin_auth_sessions_expires_at (expires_at),
      CONSTRAINT fk_ball_out_admin_auth_sessions_user
        FOREIGN KEY (user_id) REFERENCES ball_out_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_player_contexts (
      user_id CHAR(36) NOT NULL PRIMARY KEY,
      active_league_id VARCHAR(80) NULL,
      active_team_id VARCHAR(80) NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_ball_out_player_contexts_user
        FOREIGN KEY (user_id) REFERENCES ball_out_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_league_managers (
      id CHAR(36) NOT NULL PRIMARY KEY,
      league_id CHAR(36) NOT NULL,
      email VARCHAR(254) NOT NULL,
      access_code_hash CHAR(64) NOT NULL,
      fallback_password_hash VARCHAR(255) NULL,
      expires_at DATETIME NOT NULL,
      revoked_at DATETIME NULL,
      failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      locked_until DATETIME NULL,
      created_by CHAR(36) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_league_manager_email (league_id, email),
      INDEX idx_league_managers_email (email),
      INDEX idx_league_managers_expiry (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_league_manager_sessions (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      manager_id CHAR(36) NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_league_manager_sessions_manager (manager_id),
      INDEX idx_league_manager_sessions_expiry (expires_at),
      CONSTRAINT fk_league_manager_sessions_manager
        FOREIGN KEY (manager_id) REFERENCES ball_out_league_managers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_private_league_access (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      league_id VARCHAR(80) NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_private_league_access_league (league_id),
      INDEX idx_private_league_access_expiry (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ball_out_password_resets (
      user_id CHAR(36) NOT NULL PRIMARY KEY,
      code_hash CHAR(64) NULL,
      expires_at DATETIME NULL,
      sent_at DATETIME NOT NULL,
      attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      reset_token_hash CHAR(64) NULL,
      reset_token_expires_at DATETIME NULL,
      CONSTRAINT fk_ball_out_password_resets_user
        FOREIGN KEY (user_id) REFERENCES ball_out_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  const [passwordResetColumns] = await pool.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'ball_out_password_resets'
       AND COLUMN_NAME IN ('reset_token_hash', 'reset_token_expires_at')`
  );
  const existingPasswordResetColumns = new Set(
    passwordResetColumns.map((column) => String(column.COLUMN_NAME))
  );
  if (!existingPasswordResetColumns.has('reset_token_hash')) {
    await pool.query('ALTER TABLE ball_out_password_resets ADD COLUMN reset_token_hash CHAR(64) NULL');
  }
  if (!existingPasswordResetColumns.has('reset_token_expires_at')) {
    await pool.query('ALTER TABLE ball_out_password_resets ADD COLUMN reset_token_expires_at DATETIME NULL');
  }
  await pool.query('DELETE FROM ball_out_auth_sessions WHERE expires_at <= UTC_TIMESTAMP()');
  await pool.query('DELETE FROM ball_out_admin_auth_sessions WHERE expires_at <= UTC_TIMESTAMP()');
  await pool.query('DELETE FROM ball_out_league_manager_sessions WHERE expires_at <= UTC_TIMESTAMP()');
}

async function initializeMariaDbState(pool: Pool): Promise<LeagueDatabase> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT IGNORE INTO ${MARIADB_TABLE} (id, payload) VALUES (1, ?)`,
      [JSON.stringify(createEmptyDatabase())]
    );
    const [rows] = await connection.query<StateRow[]>(
      `SELECT payload FROM ${MARIADB_TABLE} WHERE id = 1 FOR UPDATE`
    );
    const payload = rows[0]?.payload;
    if (!payload) throw new Error('MariaDB league state could not be initialized.');
    await connection.commit();
    return normalizeLeagueDatabase(JSON.parse(payload) as LeagueDatabase);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function persistMariaDbState(connection: PoolConnection, db: LeagueDatabase): Promise<void> {
  await connection.execute(
    `UPDATE ${MARIADB_TABLE} SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
    [JSON.stringify(db)]
  );
}

function computeServerStandings(leagueId: string, db: LeagueDatabase) {
  const leagueTeams = db.teams.filter((t) => t.leagueId === leagueId && t.isConfirmed !== false);
  const finals = db.matches.filter(
    (m) => m.leagueId === leagueId && (m.stage === 'Regular' || m.stage === 'Group') && m.status === 'Final'
  );
  const stats = new Map<string, { teamId: string; pts: number; gd: number; gf: number; name: string }>();
  for (const t of leagueTeams) {
    stats.set(t.id, { teamId: t.id, pts: 0, gd: 0, gf: 0, name: t.name });
  }
  for (const m of finals) {
    if (m.homeScore === null || m.awayScore === null) continue;
    const h = stats.get(m.homeTeamId);
    const a = stats.get(m.awayTeamId);
    if (!h || !a) continue;
    h.gf += m.homeScore;
    a.gf += m.awayScore;
    h.gd += m.homeScore - m.awayScore;
    a.gd += m.awayScore - m.homeScore;
    if (m.homeScore > m.awayScore) h.pts += 3;
    else if (m.homeScore < m.awayScore) a.pts += 3;
    else {
      h.pts += 1;
      a.pts += 1;
    }
  }
  return Array.from(stats.values())
    .sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.name.localeCompare(b.name))
    .map((s, idx) => ({ ...s, rank: idx + 1 }));
}

function isCompetitionStructure(value: unknown): value is CompetitionStructure {
  return value === 'league-only' || value === 'knockout-only' || value === 'league-and-knockout';
}

function competitionTotalWeeks(
  structure: CompetitionStructure,
  gameWeeks: number,
  knockoutTeamCount: number
): number {
  const leagueWeeks = structure === 'knockout-only' ? 0 : gameWeeks;
  const safeKnockoutTeamCount =
    Number.isInteger(knockoutTeamCount) && knockoutTeamCount >= 2
      ? Math.min(128, knockoutTeamCount)
      : 2;
  const knockoutWeeks =
    structure === 'league-only' ? 0 : Math.ceil(Math.log2(safeKnockoutTeamCount));
  return leagueWeeks + knockoutWeeks;
}

function isValidTournamentEventDates(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length > 64) return false;
  let previousDate = '';
  for (const date of value) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) return false;
    if (previousDate && date < previousDate) return false;
    previousDate = date;
  }
  return true;
}

function getTournamentEventDate(league: League, week: number): string | undefined {
  const dates = league.tournamentEventDates;
  return dates?.length ? dates[Math.min(Math.max(week - 1, 0), dates.length - 1)] : undefined;
}

function addDaysToIsoDate(date: string, days: number): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(parsedDate.getTime())) return undefined;
  parsedDate.setUTCDate(parsedDate.getUTCDate() + days);
  return parsedDate.toISOString().slice(0, 10);
}

function isEligibleAdultBirthDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const birthDate = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(birthDate.getTime()) || birthDate.toISOString().slice(0, 10) !== value) return false;
  const today = new Date();
  let age = today.getUTCFullYear() - birthDate.getUTCFullYear();
  const birthdayHasNotOccurred =
    today.getUTCMonth() < birthDate.getUTCMonth() ||
    (today.getUTCMonth() === birthDate.getUTCMonth() && today.getUTCDate() < birthDate.getUTCDate());
  if (birthdayHasNotOccurred) age -= 1;
  return age >= 18;
}

interface AuthIdentity {
  userId: string;
  email: string;
  role: 'user' | 'host-admin' | 'admin';
}

function scopeLeagueDatabase(
  source: LeagueDatabase,
  visibleLeagueIds: Set<string>,
  identity: AuthIdentity | null
): LeagueDatabase {
  const withOrganizationLabel = (league: League): League => {
    const ownerProfile = source.hostProfiles.find(
      (profile) => profile.userId === league.ownerUserId
    );
    const ownsLeague = Boolean(identity && league.ownerUserId === identity.userId);
    const externalLinkPaid = source.leagueLinkSubscriptions?.some((subscription) =>
      subscription.leagueId === league.id &&
      subscription.status === 'active' &&
      (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now())
    ) ?? false;
    const includedLinkFeature = (source.hostingFeatures || DEFAULT_HOSTING_FEATURES)
      .find((feature) => feature.id === 'link-your-league');
    const enterpriseLinkIncluded = Boolean(
      league.ownerUserId &&
      includedLinkFeature?.planIds.some((planId) =>
        source.hostingSubscriptions.some((subscription) =>
          subscription.userId === league.ownerUserId &&
          subscription.planId === planId &&
          subscription.status === 'active' &&
          (!subscription.startsAt || Date.parse(subscription.startsAt) <= Date.now()) &&
          (!subscription.expiresAt && !subscription.currentPeriodEnd
            ? true
            : Date.parse(subscription.expiresAt || subscription.currentPeriodEnd || '') > Date.now())
        )
      )
    );
    const externalRegistrationUrl =
      ownsLeague || identity?.role === 'admin' || externalLinkPaid || enterpriseLinkIncluded
        ? league.externalRegistrationUrl
        : undefined;
    if (league.hostOrganizationType || !ownerProfile?.organizationType) {
      return { ...league, externalRegistrationUrl };
    }
    return {
      ...league,
      externalRegistrationUrl,
      hostOrganizationType: ownerProfile.organizationType,
      hostOrganizationName:
        ownerProfile.organizationType === 'school'
          ? ownerProfile.schoolName
          : ownerProfile.organizationType === 'business'
            ? ownerProfile.businessName
            : ownerProfile.organizerHandle,
    };
  };
  if (identity?.role === 'admin') {
    return {
      ...source,
      leagues: source.leagues.map(withOrganizationLabel),
      communityFollows: (source.communityFollows || []).filter(
        (follow) => follow.userId === identity.userId
      ),
    };
  }
  const leagues = source.leagues
    .filter((league) => visibleLeagueIds.has(league.id))
    .map(withOrganizationLabel);
  const ownedLeagueIds = new Set(
    leagues
      .filter((league) => league.ownerUserId === identity?.userId)
      .map((league) => league.id)
  );
  const teams = source.teams.filter((team) => visibleLeagueIds.has(team.leagueId));
  const teamIds = new Set(teams.map((team) => team.id));
  const players = source.players
    .filter((player) => visibleLeagueIds.has(player.leagueId))
    .map((player) => {
      const isSelf = Boolean(
        identity && player.email.trim().toLowerCase() === identity.email.trim().toLowerCase()
      );
      if (isSelf || ownedLeagueIds.has(player.leagueId)) return player;
      return { ...player, email: '', dateOfBirth: undefined, waiverSignatureName: undefined };
    });
  const playerIds = new Set(players.map((player) => player.id));
  const matches = source.matches.filter((match) => visibleLeagueIds.has(match.leagueId));
  const matchIds = new Set(matches.map((match) => match.id));
  const privateContactAllowed = (leagueId: string) =>
    ownedLeagueIds.has(leagueId) || Boolean(identity?.role === 'admin');
  const identityPlayerIds = new Set(
    source.players
      .filter(
        (player) =>
          identity &&
          (player.email.trim().toLowerCase() === identity.email.trim().toLowerCase() ||
            player.onCallPartner?.partnerEmail.trim().toLowerCase() ===
              identity.email.trim().toLowerCase()) &&
          !player.registrationCancelledAt
      )
      .map((player) => player.id)
  );
  const subRequests: SubRequest[] = source.subRequests.flatMap((entry): SubRequest[] => {
    const requestLeague = source.leagues.find((league) => league.id === entry.leagueId);
    if (!requestLeague) return [];
    const isLeagueParticipant = source.players.some(
      (player) =>
        player.leagueId === entry.leagueId &&
        identityPlayerIds.has(player.id) &&
        !player.registrationCancelledAt
    );
    const isLeagueOwner = ownedLeagueIds.has(entry.leagueId);
    const isCaptain = source.teams.some(
      (team) => team.id === entry.teamId && identityPlayerIds.has(team.captainId)
    );
    const canReviewApplications =
      isLeagueOwner ||
      isCaptain;
    const canSeeLeagueRequest = isLeagueParticipant || isLeagueOwner;
    const canSeeOpenNetworkRequest =
      entry.visibility === 'open-network' && requestLeague.allowCrossLeagueSubs === true;
    if (!canSeeLeagueRequest && !canSeeOpenNetworkRequest) return [];

    const ownApplication = entry.applications?.find(
      (application) =>
        application.accountHash === hashAuthValue(identity?.userId || '') ||
        identityPlayerIds.has(application.playerId)
    );
    const visibleApplications = canReviewApplications
      ? entry.applications
      : ownApplication
        ? [ownApplication]
        : [];
    const sanitizedApplications = visibleApplications?.map(
      ({ accountHash: _accountHash, ...application }) => application
    );
    if (canSeeLeagueRequest) {
      return [{
        ...entry,
        applications: sanitizedApplications,
        myApplicationStatus: ownApplication?.status,
        matchdayPassAvailable:
          ownApplication?.status === 'Accepted' &&
          entry.claimedByAccountHash === hashAuthValue(identity?.userId || ''),
        isCaptain,
      }];
    }

    return [{
      ...entry,
      fieldLocation: '',
      applications: sanitizedApplications,
      claimedByPlayerId:
        entry.claimedByAccountHash === hashAuthValue(identity?.userId || '')
          ? entry.claimedByPlayerId
          : undefined,
      claimedByName:
        entry.claimedByAccountHash === hashAuthValue(identity?.userId || '')
          ? entry.claimedByName
          : undefined,
      claimedByAccountHash: undefined,
      myApplicationStatus: ownApplication?.status,
      matchdayPassAvailable:
        ownApplication?.status === 'Accepted' &&
        entry.claimedByAccountHash === hashAuthValue(identity?.userId || ''),
      isCaptain: false,
    }];
  });

  return {
    ...source,
    leagues: leagues.map((league) => {
      if (privateContactAllowed(league.id)) return { ...league, inviteCodeHash: undefined };
      return {
        ...league,
        ownerUserId: undefined,
        inviteCodeHash: undefined,
      };
    }),
    venues: source.venues.filter((venue) => leagues.some((league) => league.venueId === venue.id)),
    teams,
    players,
    matches,
    transfers: source.transfers.filter((entry) => visibleLeagueIds.has(entry.leagueId)),
    doneDeals: source.doneDeals.filter((entry) => visibleLeagueIds.has(entry.leagueId)),
    staff: [],
    promoCodes: [],
    hostingPromoCodes: [],
    hostingConversionEvents: [],
    waitlist: source.waitlist
      .filter((entry) => visibleLeagueIds.has(entry.leagueId))
      .map((entry) =>
        ownedLeagueIds.has(entry.leagueId) ||
        Boolean(identity && entry.email.trim().toLowerCase() === identity.email.trim().toLowerCase())
          ? entry
          : { ...entry, email: '' }
      ),
    rides: source.rides.filter((entry) => visibleLeagueIds.has(entry.leagueId)),
    teamMessages: source.teamMessages.filter((entry) => teamIds.has(entry.teamId)),
    directMessages: source.directMessages.filter(
      (entry) =>
        playerIds.has(entry.fromPlayerId) &&
        playerIds.has(entry.toPlayerId) &&
        (identityPlayerIds.has(entry.fromPlayerId) || identityPlayerIds.has(entry.toPlayerId))
    ),
    supportTickets: (source.supportTickets || []).filter(
      (ticket) => ownedLeagueIds.has(ticket.leagueId) || ticket.createdByUserId === identity?.userId
    ),
    rsvps: source.rsvps.filter(
      (entry) => teamIds.has(entry.teamId) && playerIds.has(entry.playerId) && matchIds.has(entry.matchId)
    ),
    polls: source.polls.filter(
      (entry) =>
        teamIds.has(entry.teamId) &&
        (entry.leagueId === undefined || visibleLeagueIds.has(entry.leagueId))
    ),
    newsPosts: source.newsPosts.filter(
      (entry) => entry.isGlobal === true || visibleLeagueIds.has(entry.leagueId)
    ),
    communityFollows: (source.communityFollows || []).filter(
      (follow) => follow.userId === identity?.userId
    ),
    opponentMessages: source.opponentMessages.filter((entry) => matchIds.has(entry.matchId)),
    mutedPlayerIds: source.mutedPlayerIds.filter((playerId) => playerIds.has(playerId)),
    subRequests,
    motmVotes: source.motmVotes.filter(
      (entry) => teamIds.has(entry.teamId) && matchIds.has(entry.matchId)
    ),
    championsCup: {
      ...source.championsCup,
      linkedLeagueIds: source.championsCup.linkedLeagueIds.filter((id) => visibleLeagueIds.has(id)),
      matches: source.championsCup.matches.filter(
        (match) => teamIds.has(match.homeTeamId) && teamIds.has(match.awayTeamId)
      ),
      enabled:
        source.championsCup.enabled &&
        source.championsCup.linkedLeagueIds.some((id) => visibleLeagueIds.has(id)),
    },
    teamInvites: source.teamInvites
      .filter((entry) => visibleLeagueIds.has(entry.leagueId))
      .map((entry) =>
        ownedLeagueIds.has(entry.leagueId) ||
        Boolean(identity && entry.invitedEmail?.trim().toLowerCase() === identity.email.trim().toLowerCase())
          ? entry
          : { ...entry, invitedEmail: undefined, invitedDateOfBirth: undefined }
      ),
    freeAgentInvites: source.freeAgentInvites.filter((entry) => visibleLeagueIds.has(entry.leagueId)),
    rosterOpenings: (source.rosterOpenings || []).filter((entry) => visibleLeagueIds.has(entry.leagueId)),
    pressConferences: (source.pressConferences || []).filter((entry) => matchIds.has(entry.matchId)),
    matchReactions: (source.matchReactions || []).filter((entry) => matchIds.has(entry.matchId)),
    teamAchievements: (source.teamAchievements || []).filter((entry) => visibleLeagueIds.has(entry.leagueId)),
    hostingSubscriptions: source.hostingSubscriptions.filter(
      (subscription) =>
        subscription.userId === identity?.userId &&
        (subscription.status === 'active' || subscription.status === 'past_due')
    ),
    platformFeeAddonSubscriptions: (source.platformFeeAddonSubscriptions || []).filter(
      (subscription) => subscription.userId === identity?.userId
    ),
    leagueLinkSubscriptions: (source.leagueLinkSubscriptions || []).filter(
      (subscription) =>
        subscription.userId === identity?.userId ||
        (subscription.leagueId ? ownedLeagueIds.has(subscription.leagueId) : false)
    ),
    hostingFeatureSubscriptions: (source.hostingFeatureSubscriptions || []).filter(
      (subscription) =>
        subscription.userId === identity?.userId ||
        ownedLeagueIds.has(subscription.leagueId)
    ),
    hostProfiles: source.hostProfiles
      .filter((profile) => profile.userId === identity?.userId)
      .map(({ stripeConnectState: _state, stripeConnectStateExpiresAt: _expiresAt, ...profile }) => profile),
    hostPerks: source.hostPerks.filter((perk) => perk.userId === identity?.userId),
  };
}

interface AuthIdentityRow extends RowDataPacket {
  userId: string;
  email: string;
  role: string;
}

function hashAuthValue(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(`scrypt:${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [algorithm, salt, expectedHex] = storedHash.split(':');
  if (algorithm !== 'scrypt' || !salt || !expectedHex || !/^[a-f0-9]{128}$/i.test(expectedHex)) {
    return Promise.resolve(false);
  }
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      const expected = Buffer.from(expectedHex, 'hex');
      resolve(expected.length === derivedKey.length && timingSafeEqual(expected, derivedKey));
    });
  });
}

const ADMIN_AUTH_COOKIE_NAME = 'ball_out_admin_session';
const ADMIN_AUTH_SESSION_DURATION_MS = 8 * 60 * 60 * 1000;

function getAdminSessionToken(req: express.Request): string | null {
  const cookie = req.header('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${ADMIN_AUTH_COOKIE_NAME}=`));
  return cookie ? decodeURIComponent(cookie.slice(ADMIN_AUTH_COOKIE_NAME.length + 1)) : null;
}

function setAdminSessionCookie(res: express.Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/api; SameSite=Strict; Max-Age=${ADMIN_AUTH_SESSION_DURATION_MS / 1000}${secure}`
  );
}

function clearAdminSessionCookie(res: express.Response): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const existing = res.getHeader('Set-Cookie');
  const cookies = Array.isArray(existing) ? existing : existing ? [String(existing)] : [];
  res.setHeader('Set-Cookie', [
    ...cookies,
    `${ADMIN_AUTH_COOKIE_NAME}=; HttpOnly; Path=/api; SameSite=Strict; Max-Age=0${secure}`,
  ]);
}

function getSessionTokenFromRequest(req: express.Request, allowCookie = false): string | null {
  const authorization = req.header('authorization');
  if (authorization?.startsWith('Bearer ')) {
    return authorization.slice('Bearer '.length).trim() || null;
  }
  if (!allowCookie) return null;
  const cookie = req.header('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${AUTH_COOKIE_NAME}=`));
  return cookie ? decodeURIComponent(cookie.slice(AUTH_COOKIE_NAME.length + 1)) : null;
}

function setSessionCookie(res: express.Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${AUTH_SESSION_DURATION_MS / 1000}${secure}`
  );
}

function clearSessionCookie(res: express.Response): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${AUTH_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`
  );
}

function getAccountRole(storedRole: string): 'user' | 'host-admin' | 'admin' {
  if (storedRole === 'admin') return 'admin';
  return storedRole === 'host-admin' ? 'host-admin' : 'user';
}

async function findSessionIdentity(token: string): Promise<AuthIdentity | null> {
  const pool = getMariaDbPool();
  const [rows] = await pool.execute<AuthIdentityRow[]>(
    `SELECT users.id AS userId, users.email, users.role
     FROM ball_out_auth_sessions
     INNER JOIN ball_out_users AS users ON users.id = ball_out_auth_sessions.user_id
     WHERE ball_out_auth_sessions.token_hash = ?
       AND ball_out_auth_sessions.expires_at > UTC_TIMESTAMP()
       AND users.email_verified_at IS NOT NULL
     LIMIT 1`,
    [hashAuthValue(token)]
  );
  const identity = rows[0];
  if (!identity) return null;
  return {
    userId: identity.userId,
    email: identity.email.toLowerCase(),
    role: getAccountRole(identity.role),
  };
}

async function createAuthSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + AUTH_SESSION_DURATION_MS)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
  await getMariaDbPool().execute(
    'INSERT INTO ball_out_auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    [hashAuthValue(token), userId, expiresAt]
  );
  return token;
}

class VerificationEmailDeliveryError extends Error {}

type VerificationDeliveryMethod = 'email' | 'local-console';

function isSmtpConfigured(): boolean {
  const port = Number(process.env.SMTP_PORT);
  const secure = process.env.SMTP_SECURE?.trim().toLowerCase();
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      Number.isInteger(port) &&
      port > 0 &&
      port <= 65535 &&
      ['true', 'false', '1', '0', 'yes', 'no'].includes(secure || '') &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS &&
      process.env.SMTP_FROM?.trim()
  );
}

function getSmtpTransporter(): import('nodemailer').Transporter {
  if (!isSmtpConfigured()) {
    throw new Error(
      'SMTP email is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, and SMTP_FROM.'
    );
  }
  if (!smtpTransporter) {
    const port = Number(process.env.SMTP_PORT);
    const secure = ['true', '1', 'yes'].includes((process.env.SMTP_SECURE || '').trim().toLowerCase());
    smtpTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return smtpTransporter;
}

async function sendAppEmail(message: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  await getSmtpTransporter().sendMail({
    from: process.env.SMTP_FROM,
    ...message,
  });
}

function logLocalVerificationCode(email: string, code: string): VerificationDeliveryMethod {
  console.warn('Email was not delivered. Using the local-development verification code below instead.');
  console.info(`[LOCAL VERIFICATION CODE] ${email}: ${code}`);
  return 'local-console';
}

async function sendEmailVerification(
  email: string,
  code: string
): Promise<VerificationDeliveryMethod> {
  if (!isSmtpConfigured()) {
    if (LOCAL_EMAIL_VERIFICATION_FALLBACK) {
      return logLocalVerificationCode(email, code);
    }
    throw new VerificationEmailDeliveryError(
      'Email verification is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, and SMTP_FROM.'
    );
  }
  try {
    await sendAppEmail({
      to: email,
      subject: 'Verify your Ball Out Soccer account',
      html: `<p>Your Ball Out Soccer verification code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:6px">${code}</p><p>This code expires in 15 minutes. If you did not request it, you can ignore this email.</p>`,
    });
    return 'email';
  } catch (error) {
    if (error instanceof VerificationEmailDeliveryError) throw error;
    console.error('SMTP failed to deliver an account verification code.', error);
    if (LOCAL_EMAIL_VERIFICATION_FALLBACK) {
      return logLocalVerificationCode(email, code);
    }
    throw new VerificationEmailDeliveryError(
      error instanceof Error
        ? `The verification email could not be sent: ${error.message}`
        : 'The verification email could not be sent. Check the SMTP configuration and try again.'
    );
  }
}

export async function createApp() {
  const app = express();
  const privateInviteAttempts = new Map<string, { count: number; resetAt: number }>();
  const consumePrivateInviteAttempt = (req: express.Request): number => {
    const now = Date.now();
    const address = req.ip || req.socket.remoteAddress || 'unknown';
    const window = privateInviteAttempts.get(address);
    if (!window || window.resetAt <= now) {
      privateInviteAttempts.set(address, { count: 1, resetAt: now + 60_000 });
      return 0;
    }
    if (window.count >= 10) return Math.ceil((window.resetAt - now) / 1000);
    window.count += 1;
    if (privateInviteAttempts.size > 10_000) {
      for (const [key, attemptWindow] of privateInviteAttempts) {
        if (attemptWindow.resetAt <= now) privateInviteAttempts.delete(key);
      }
    }
    return 0;
  };
  if (!MARIADB_CONFIGURED) {
    throw new Error(
      'Configure DB_HOST, DB_NAME, and DB_USER for MariaDB. DB_PASSWORD is required except for passwordless localhost development.'
    );
  }
  let db: LeagueDatabase;
  const pool = getMariaDbPool();
  await ensureMariaDbSchema(pool);
  db = await initializeMariaDbState(pool);
  console.info('MariaDB tables are ready.');
  const leagueImageDirectory = path.join(__dirname, 'data', 'uploads');
  app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '4mb' }));
  app.set('json replacer', (key: string, value: unknown) =>
    [
      'stripeCustomerId',
      'stripePaymentMethodId',
      'captainPaymentIntentId',
      'captainAccountId',
      'captainClerkUserId',
      'captainSetupSessionId',
      'captainRegistrationSessionId',
      'registrationCheckoutSessionId',
      'registrationPaymentIntentId',
      'balanceCheckoutSessionId',
      'balanceCheckoutAmountCents',
      'balanceCheckoutPaymentIntentId',
      'lastBalanceCollectionAttemptDate',
      'checkoutSessionId',
      'paymentIntentId',
      'stripeProcessedEventIds',
      'inviteCodeHash',
      'stripeCheckoutSessionId',
    ].includes(key)
      ? undefined
      : value
  );

  const stripe = process.env.STRIPE_SECRET_KEY
    ? new Stripe(process.env.STRIPE_SECRET_KEY)
    : undefined;
  class RegistrationPaymentRoutingError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'RegistrationPaymentRoutingError';
    }
  }
  const registrationPaymentErrorMessage = (error: unknown, fallback: string): string =>
    error instanceof RegistrationPaymentRoutingError ? error.message : fallback;
  const verifiedIdentity = async (
    req: express.Request,
    res: express.Response
  ): Promise<AuthIdentity | null> => {
    if (!MARIADB_CONFIGURED) {
      res.status(503).json({ error: 'Authentication is not configured on this server.' });
      return null;
    }
    const token = getSessionTokenFromRequest(req);
    if (!token) {
      res.status(401).json({ error: 'Sign in with a verified email address to continue.' });
      return null;
    }
    try {
      const identity = await findSessionIdentity(token);
      if (!identity) {
        res.status(401).json({ error: 'Your sign-in session has expired. Sign in again.' });
        return null;
      }
      return identity;
    } catch (error) {
      console.error('Unable to verify the database account session.', error);
      res.status(503).json({ error: 'Could not verify your account right now.' });
      return null;
    }
  };
  const optionalIdentity = async (req: express.Request): Promise<AuthIdentity | null> => {
    const token = getSessionTokenFromRequest(req, true);
    if (!token) return null;
    try {
      return await findSessionIdentity(token);
    } catch (error) {
      console.error('Unable to verify an optional account session.', error);
      return null;
    }
  };
  const hasActiveHostingEntitlement = (userId: string): boolean =>
    (() => {
      const profile = db.hostProfiles.find((entry) => entry.userId === userId);
      if (profile?.status === 'paused' || profile?.deactivatedAt) return false;
      const now = Date.now();
      const hasSubscription = db.hostingSubscriptions.some((subscription) => {
        if (subscription.userId !== userId || subscription.status !== 'active') return false;
        if (subscription.startsAt && Date.parse(subscription.startsAt) > now) return false;
        const expiry = subscription.expiresAt || subscription.currentPeriodEnd;
        return !expiry || Date.parse(expiry) > now;
      });
      const hasPass = db.hostPerks.some(
        (perk) =>
          perk.userId === userId &&
          perk.type === 'tier-pass' &&
          !perk.revokedAt &&
          (!perk.startsAt || Date.parse(perk.startsAt) <= now) &&
          Boolean(perk.expiresAt && Date.parse(perk.expiresAt) > now)
      );
      const hasGracePeriod = Boolean(
        profile?.gracePeriodEndsAt && Date.parse(profile.gracePeriodEndsAt) > now
      );
      return hasSubscription || hasPass || hasGracePeriod;
    })();
  const hostingPlanForUser = (userId: string): HostingPlan['id'] => {
    const subscriptions = db.hostingSubscriptions
      .filter(
        (subscription) =>
          subscription.userId === userId && subscription.status !== 'cancelled'
      )
      .sort((left, right) => {
        const leftEnd = Date.parse(left.currentPeriodEnd || left.expiresAt || '') || 0;
        const rightEnd = Date.parse(right.currentPeriodEnd || right.expiresAt || '') || 0;
        return rightEnd - leftEnd;
      });
    const now = Date.now();
    const activeSubscription = subscriptions.find((subscription) => {
      if (subscription.status !== 'active') return false;
      if (subscription.startsAt && Date.parse(subscription.startsAt) > now) return false;
      const end = Date.parse(subscription.expiresAt || subscription.currentPeriodEnd || '');
      return !Number.isFinite(end) || end > now;
    });
    if (activeSubscription) return activeSubscription.planId;
    const profile = db.hostProfiles.find((entry) => entry.userId === userId);
    if (profile?.gracePeriodEndsAt && Date.parse(profile.gracePeriodEndsAt) > now) {
      return subscriptions.find((subscription) =>
        (subscription.status === 'active' || subscription.status === 'past_due') &&
        (!subscription.startsAt || Date.parse(subscription.startsAt) <= now)
      )
        ?.planId || 'starter';
    }
    return 'starter';
  };
  const activePlatformFeeAddon = (userId: string): PlatformFeeAddonSubscription | undefined =>
    db.platformFeeAddonSubscriptions?.find((subscription) => {
      if (subscription.userId !== userId || subscription.status !== 'active') return false;
      return !subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now();
    });
  const registrationPaymentRouting = async (
    league: League,
    amountCad: number
  ): Promise<{
    paymentIntentData: Stripe.Checkout.SessionCreateParams.PaymentIntentData;
    metadata: Record<string, string>;
  }> => {
    if (!league.ownerUserId) return { paymentIntentData: {}, metadata: {} };
    const profile = db.hostProfiles.find((entry) => entry.userId === league.ownerUserId);
    if (!profile?.stripeAccountId) {
      throw new RegistrationPaymentRoutingError(
        'The league host must connect Stripe before collecting registration payments.'
      );
    }
    if (!stripe) throw new RegistrationPaymentRoutingError('Stripe payments are not configured on this server.');
    const account = await stripe.accounts.retrieve(profile.stripeAccountId);
    if ('deleted' in account) {
      profile.stripeAccountId = undefined;
      profile.stripeAccountChargesEnabled = false;
      profile.stripeAccountPayoutsEnabled = false;
      saveDatabase(db);
      throw new RegistrationPaymentRoutingError('The league host connected Stripe account is no longer available.');
    }
    profile.stripeAccountChargesEnabled = account.charges_enabled;
    profile.stripeAccountPayoutsEnabled = account.payouts_enabled;
    if (!account.charges_enabled || !account.payouts_enabled) {
      saveDatabase(db);
      throw new RegistrationPaymentRoutingError(
        'The league host must finish Stripe account setup before collecting registration payments.'
      );
    }
    const plan = db.hostingPlans.find((entry) => entry.id === hostingPlanForUser(league.ownerUserId!));
    const feePercent = activePlatformFeeAddon(league.ownerUserId)
      ? 0
      : Math.min(
          100,
          Math.max(
            0,
            Number.isFinite(Number(plan?.platformFeePercent))
              ? Number(plan?.platformFeePercent)
              : HOSTING_PLAN_TIER_DETAILS[hostingPlanForUser(league.ownerUserId)].platformFeePercent
          )
        );
    const amountCents = Math.max(0, Math.round(amountCad * 100));
    const applicationFeeAmountCents = Math.round((amountCents * feePercent) / 100);
    const metadata = {
      stripeDestinationAccountId: account.id,
      platformFeePercent: String(feePercent),
      platformFeeAmountCents: String(applicationFeeAmountCents),
    };
    const paymentIntentData: Stripe.Checkout.SessionCreateParams.PaymentIntentData = {
      on_behalf_of: account.id,
      transfer_data: { destination: account.id },
      metadata,
      ...(applicationFeeAmountCents > 0
        ? { application_fee_amount: applicationFeeAmountCents }
        : {}),
    };
    return { paymentIntentData, metadata };
  };
  const refundRegistrationPayment = async (
    paymentIntentId: string,
    idempotencyKey: string,
    amountCents?: number
  ): Promise<void> => {
    if (!stripe) throw new Error('Stripe payments are not configured on this server.');
    const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
    const destinationAccountId = intent.metadata?.stripeDestinationAccountId;
    const platformFeeAmountCents = Number(intent.metadata?.platformFeeAmountCents || 0);
    await stripe.refunds.create(
      {
        payment_intent: paymentIntentId,
        ...(amountCents !== undefined ? { amount: amountCents } : {}),
        ...(destinationAccountId
          ? {
              reverse_transfer: true,
              ...(platformFeeAmountCents > 0 ? { refund_application_fee: true } : {}),
            }
          : {}),
      },
      { idempotencyKey }
    );
  };
  const hostingFeatureEnabled = (
    userId: string,
    featureId: string,
    leagueId?: string
  ): boolean => {
    const feature = db.hostingFeatures?.find((entry) => entry.id === featureId);
    if (!feature) return false;
    if (
      hasActiveHostingEntitlement(userId) &&
      feature.planIds.includes(hostingPlanForUser(userId))
    ) return true;
    const profile = db.hostProfiles.find((entry) => entry.userId === userId);
    if (profile?.status === 'paused' || profile?.deactivatedAt) return false;
    if (!leagueId) return false;
    return db.hostingFeatureSubscriptions?.some((subscription) =>
      subscription.userId === userId &&
      subscription.leagueId === leagueId &&
      subscription.featureId === featureId &&
      subscription.status === 'active' &&
      (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now())
    ) ?? false;
  };
  const hasActiveLeagueLinkSubscription = (
    userId: string,
    leagueId?: string
  ): boolean =>
    db.leagueLinkSubscriptions?.some((subscription) =>
      subscription.userId === userId &&
      (leagueId === undefined
        ? true
        : subscription.leagueId === leagueId) &&
      subscription.status === 'active' &&
      (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now())
    ) ?? false;
  const hasLinkLeagueFeatureAccess = (userId: string): boolean =>
    hasActiveHostingEntitlement(userId) && hostingFeatureEnabled(userId, 'link-your-league');
  const hasLinkLeagueAccess = (userId: string, leagueId?: string): boolean =>
    hasLinkLeagueFeatureAccess(userId) ||
    hasActiveLeagueLinkSubscription(userId, leagueId);
  const hasScheduleOnlyAccess = (userId: string): boolean => {
    const profile = db.hostProfiles.find((entry) => entry.userId === userId);
    return (
      profile?.status !== 'paused' &&
      !profile?.deactivatedAt &&
      !hasActiveHostingEntitlement(userId) &&
      hasActiveLeagueLinkSubscription(userId)
    );
  };
  const hostCapacityUsage = (userId: string) => {
    const hostLeagues = db.leagues.filter(
      (league) => league.ownerUserId === userId && league.status !== 'COMPLETED'
    );
    const hostLeagueIds = new Set(hostLeagues.map((league) => league.id));
    const hostTeams = db.teams.filter(
      (team) =>
        hostLeagueIds.has(team.leagueId) &&
        !team.registrationUnavailable &&
        !team.registrationCancelledAt
    );
    const hostTeamIds = new Set(hostTeams.map((team) => team.id));
    const hostPlayers = db.players.filter(
      (player) =>
        hostLeagueIds.has(player.leagueId) &&
        hostTeamIds.has(player.teamId) &&
        !player.registrationCancelledAt
    );
    const activePlayerMemberships = new Set(
      hostPlayers
        .map((player) => `${player.leagueId}:${player.email.trim().toLowerCase()}`)
        .filter((key) => !key.endsWith(':'))
    );
    const reservedInviteEmails = new Set(
      db.teamInvites
        .filter(
          (invite) =>
            hostLeagueIds.has(invite.leagueId) &&
            hostTeamIds.has(invite.teamId) &&
            (invite.status === 'Pending' || invite.status === 'Payment Pending') &&
            (!invite.invitedEmail ||
              !activePlayerMemberships.has(`${invite.leagueId}:${invite.invitedEmail.trim().toLowerCase()}`))
        )
        .map((invite) => `${invite.leagueId}:${invite.invitedEmail?.trim().toLowerCase() || invite.id}`)
    );
    for (const invite of db.freeAgentInvites) {
      if (
        hostLeagueIds.has(invite.leagueId) &&
        invite.status === 'Pending' &&
        (!invite.friendEmail ||
          !activePlayerMemberships.has(`${invite.leagueId}:${invite.friendEmail.trim().toLowerCase()}`))
      ) {
        reservedInviteEmails.add(`${invite.leagueId}:${invite.friendEmail?.trim().toLowerCase() || invite.id}`);
      }
    }
    return {
      events: hostLeagues.length,
      teams: hostTeams.length,
      players: hostPlayers.length + reservedInviteEmails.size,
    };
  };
  const hostCapacityLimit = (
    userId: string,
    resource: 'events' | 'teams' | 'players'
  ): number | null => {
    const planId = hostingPlanForUser(userId);
    const plan = db.hostingPlans.find((entry) => entry.id === planId);
    const fallback = HOSTING_PLAN_TIER_DETAILS[planId];
    if (resource === 'events') return plan?.maxEvents ?? fallback.maxEvents;
    if (resource === 'teams') return plan?.maxTeams ?? fallback.maxTeams;
    return plan?.maxPlayers ?? fallback.maxPlayers;
  };
  const hostCapacityErrorForAddition = (
    userId: string,
    addition: ReturnType<typeof hostCapacityUsage>,
    usage = hostCapacityUsage(userId)
  ): string | undefined => {
    const limits = {
      events: hostCapacityLimit(userId, 'events'),
      teams: hostCapacityLimit(userId, 'teams'),
      players: hostCapacityLimit(userId, 'players'),
    };
    for (const resource of ['events', 'teams', 'players'] as const) {
      const limit = limits[resource];
      if (limit !== null && usage[resource] + addition[resource] > limit) {
        const label = resource === 'events' ? 'events' : resource;
        return `Your hosting plan allows up to ${limit} active ${label}. Upgrade your plan to add more.`;
      }
    }
    return undefined;
  };
  const canManageLeague = (identity: AuthIdentity, leagueId: string): boolean =>
    identity.role === 'admin' ||
    (identity.role === 'host-admin' &&
      hasActiveHostingEntitlement(identity.userId) &&
      db.leagues.some(
        (league) => league.id === leagueId && league.ownerUserId === identity.userId
      ));
  const findHostUserId = async (email: string): Promise<string | undefined> => {
    if (!email) return undefined;
    const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
      `SELECT id FROM ball_out_users
       WHERE LOWER(email) = ? AND role = 'host-admin' AND email_verified_at IS NOT NULL
       LIMIT 1`,
      [email.trim().toLowerCase()]
    );
    return rows[0] ? String(rows[0].id) : undefined;
  };
  const privateLeagueIdsForRequest = async (req: express.Request): Promise<Set<string>> => {
    const tokens = (req.header('x-private-league-access') || '')
      .split(',')
      .map((token) => token.trim())
      .filter((token) => /^[A-Za-z0-9_-]{32,100}$/.test(token))
      .slice(0, 20);
    if (tokens.length === 0) return new Set();
    try {
      const placeholders = tokens.map(() => '?').join(', ');
      const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT DISTINCT league_id AS leagueId
         FROM ball_out_private_league_access
         WHERE token_hash IN (${placeholders}) AND expires_at > UTC_TIMESTAMP()`,
        tokens.map(hashAuthValue)
      );
      return new Set(rows.map((row) => String(row.leagueId)));
    } catch (error) {
      console.error('Unable to verify private league access.', error);
      return new Set();
    }
  };
  const visibleLeagueIdsForRequest = async (
    req: express.Request,
    identity: AuthIdentity | null
  ): Promise<Set<string>> => {
    if (identity?.role === 'admin') return new Set(db.leagues.map((league) => league.id));
    const visible = new Set(
      db.leagues
        .filter((league) => league.visibility !== 'private' && !league.unpublishedAt)
        .map((league) => league.id)
    );
    if (identity) {
      for (const league of db.leagues) {
        if (league.ownerUserId === identity.userId) visible.add(league.id);
      }
      for (const player of db.players) {
        if (
          (player.email.trim().toLowerCase() === identity.email.trim().toLowerCase() ||
            player.onCallPartner?.partnerEmail.trim().toLowerCase() ===
              identity.email.trim().toLowerCase()) &&
          !player.registrationCancelledAt
        ) {
          visible.add(player.leagueId);
        }
      }
      for (const team of db.teams) {
        if (
          team.captainAccountId === identity.userId &&
          !team.registrationUnavailable
        ) {
          visible.add(team.leagueId);
        }
      }
    }
    for (const leagueId of await privateLeagueIdsForRequest(req)) visible.add(leagueId);
    return visible;
  };
  const apiRequestPath = (req: express.Request): string =>
    req.originalUrl.split('?')[0] || '/';
  const requestLeagueIds = (req: express.Request): Set<string> => {
    const leagueIds = new Set<string>();
    const addLeagueId = (value: unknown) => {
      if (typeof value === 'string' && value.trim()) leagueIds.add(value.trim());
    };
    const body = req.body as Record<string, unknown> | undefined;
    if (body && typeof body === 'object') {
      addLeagueId(body.leagueId);
      addLeagueId(body.targetLeagueId);
      for (const key of ['teamId', 'playerId', 'matchId', 'openingId', 'inviteId', 'ticketId']) {
        const value = body[key];
        if (typeof value !== 'string') continue;
        const league =
          db.leagues.find((entry) => entry.id === value) ||
          db.teams.find((entry) => entry.id === value) ||
          db.players.find((entry) => entry.id === value) ||
          db.matches.find((entry) => entry.id === value) ||
          db.rosterOpenings?.find((entry) => entry.id === value) ||
          db.teamInvites.find((entry) => entry.id === value) ||
          db.freeAgentInvites.find((entry) => entry.id === value) ||
          db.supportTickets?.find((entry) => entry.id === value);
        if (league && 'leagueId' in league) addLeagueId(league.leagueId);
        else if (league && 'id' in league) addLeagueId(league.id);
      }
      for (const key of ['teamIds', 'playerIds', 'matchIds']) {
        const values = body[key];
        if (!Array.isArray(values)) continue;
        for (const value of values) {
          if (typeof value !== 'string') continue;
          const item =
            db.teams.find((entry) => entry.id === value) ||
            db.players.find((entry) => entry.id === value) ||
            db.matches.find((entry) => entry.id === value);
          if (item && 'leagueId' in item) addLeagueId(item.leagueId);
        }
      }
    }

    const parts = apiRequestPath(req).split('/').filter(Boolean);
    if (parts[1] === 'admin' && parts[2] === 'leagues' && parts[3]) addLeagueId(parts[3]);
    if (parts[1] === 'hosting' && parts[2] === 'league-links' && parts[3]) {
      addLeagueId(parts[3]);
    }
    if (parts[1] === 'leagues' && parts[2] && parts[2] !== 'invite-access') {
      if (db.leagues.some((league) => league.id === parts[2])) addLeagueId(parts[2]);
    }
    if (parts[1] === 'matches' && parts[2]) {
      addLeagueId(db.matches.find((match) => match.id === parts[2])?.leagueId);
    }
    if (parts[1] === 'teams' && parts[2]) {
      addLeagueId(db.teams.find((team) => team.id === parts[2])?.leagueId);
    }
    if (parts[1] === 'players' && parts[2]) {
      addLeagueId(db.players.find((player) => player.id === parts[2])?.leagueId);
    }
    if (parts[1] === 'subs' && parts[2]) {
      addLeagueId(db.subRequests.find((sub) => sub.id === parts[2])?.leagueId);
    }
    if (parts[1] === 'roster-openings' && parts[2]) {
      addLeagueId(db.rosterOpenings?.find((opening) => opening.id === parts[2])?.leagueId);
    }
    if (parts[1] === 'support' && parts[2] === 'tickets' && parts[3]) {
      addLeagueId(db.supportTickets?.find((ticket) => ticket.id === parts[3])?.leagueId);
    }
    if (parts[1] === 'roster-applications' && parts[2]) {
      addLeagueId(db.teamInvites.find((invite) => invite.id === parts[2])?.leagueId);
    }
    return leagueIds;
  };
  const isPublicRosterApplication = (req: express.Request): boolean => {
    const path = apiRequestPath(req);
    if (req.method !== 'POST' || !/^\/api\/roster-openings\/[^/]+\/join$/.test(path)) {
      return false;
    }
    const openingId = path.split('/')[3];
    const opening = db.rosterOpenings?.find((entry) => entry.id === openingId);
    const league = db.leagues.find((entry) => entry.id === opening?.leagueId);
    return Boolean(
      league &&
      (league.visibility !== 'private' || league.allowPublicFreeAgentApplications)
    );
  };
  const isOpenNetworkSubApplication = (req: express.Request): boolean => {
    const path = apiRequestPath(req);
    if (req.method !== 'POST' || !/^\/api\/subs\/[^/]+\/apply$/.test(path)) {
      return false;
    }
    const subId = path.split('/')[3];
    const sub = db.subRequests.find((entry) => entry.id === subId);
    const league = db.leagues.find((entry) => entry.id === sub?.leagueId);
    return Boolean(sub?.visibility === 'open-network' && league?.allowCrossLeagueSubs === true);
  };
  const isAuthorizedSubMatchdayPass = (
    req: express.Request,
    identity: AuthIdentity | null
  ): boolean => {
    const path = apiRequestPath(req);
    if (!identity || req.method !== 'GET' || !/^\/api\/subs\/[^/]+\/matchday-pass$/.test(path)) {
      return false;
    }
    const subId = path.split('/')[3];
    const sub = db.subRequests.find((entry) => entry.id === subId);
    return Boolean(
      sub?.visibility === 'open-network' &&
      (sub.status === 'Claimed' || sub.status === 'Filled') &&
      sub.claimedByAccountHash === hashAuthValue(identity.userId)
    );
  };
  const isPlatformOwnerRoute = (req: express.Request): boolean => {
    const path = apiRequestPath(req);
    if (path.startsWith('/api/admin/')) {
      return !(
        path === '/api/admin/rosters' ||
        path === '/api/admin/teams' ||
        /^\/api\/admin\/leagues\/[^/]+\/(participants\/[^/]+|teams\/[^/]+\/cancel-registration)$/.test(path)
      );
    }
    if (path === '/api/partners' && req.method === 'POST') return false;
    return ['/api/brand', '/api/cities', '/api/venues', '/api/staff', '/api/partners', '/api/promos', '/api/super-cup']
      .some((route) => {
        const matches = path === route || path.startsWith(`${route}/`);
        return matches && !(route === '/api/partners' && req.method === 'POST');
      });
  };
  const isOwnerOrHostOnlyRoute = (req: express.Request): boolean => {
    const path = apiRequestPath(req);
    return (path === '/api/leagues' && req.method === 'POST') ||
    (/^\/api\/leagues\/[^/]+$/.test(path) && ['PATCH', 'DELETE'].includes(req.method)) ||
    (/^\/api\/leagues\/[^/]+\/(duplicate|generate-schedule|generate-knockout)$/.test(path) &&
      req.method === 'POST') ||
    (/^\/api\/hosting\/league-links\/[^/]+\/schedule$/.test(path) && req.method === 'PUT') ||
    (/^\/api\/teams\/[^/]+$/.test(path) && req.method === 'PATCH') ||
    (/^\/api\/matches\/[^/]+$/.test(path) && req.method === 'PATCH') ||
    (/^\/api\/matches\/[^/]+\/submit-result$/.test(path) && req.method === 'POST') ||
    (/^\/api\/players\/[^/]+\/clear-suspension$/.test(path) && req.method === 'POST') ||
    (['/api/admin/rosters', '/api/admin/teams'].includes(path) && req.method === 'POST') ||
    (/^\/api\/admin\/leagues\/[^/]+\/(participants\/[^/]+|teams\/[^/]+\/cancel-registration)$/.test(path) &&
      ['DELETE', 'POST'].includes(req.method));
  };
  const isHostSetupRoute = (req: express.Request): boolean => {
    const path = apiRequestPath(req);
    return path === '/api/hosting/setup' ||
      path === '/api/hosting/setup/code-availability';
  };
  const isPrivateAccessRequest = (req: express.Request): boolean => {
    const path = apiRequestPath(req);
    return path.match(/^\/api\/leagues\/[^/]+\/invite-access$/) !== null ||
      path === '/api/private-leagues/invite-access';
  };
  const verifiedLeagueManager = async (
    req: express.Request,
    res: express.Response,
    leagueId?: string
  ): Promise<{ managerId: string; leagueId: string; email: string } | null> => {
    const token = getSessionTokenFromRequest(req);
    if (!token) {
      res.status(401).json({ error: 'Enter your league manager code or password to sign in.' });
      return null;
    }
    try {
      const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT managers.id AS managerId, managers.league_id AS leagueId, managers.email
         FROM ball_out_league_manager_sessions AS sessions
         INNER JOIN ball_out_league_managers AS managers ON managers.id = sessions.manager_id
         WHERE sessions.token_hash = ?
           AND sessions.expires_at > UTC_TIMESTAMP()
           AND managers.expires_at > UTC_TIMESTAMP()
           AND managers.revoked_at IS NULL
           AND managers.failed_attempts < 5
         LIMIT 1`,
        [hashAuthValue(token)]
      );
      const row = rows[0] as
        | (RowDataPacket & { managerId: string; leagueId: string; email: string })
        | undefined;
      if (!row) {
        res.status(401).json({ error: 'Your league manager session expired. Sign in again.' });
        return null;
      }
      const managedLeague = db.leagues.find((entry) => entry.id === row.leagueId);
      if (!managedLeague || managedLeague.status === 'COMPLETED') {
        res.status(403).json({ error: 'Manager access has ended because this season is complete.' });
        return null;
      }
      if (leagueId && row.leagueId !== leagueId) {
        res.status(403).json({ error: 'This manager account cannot access another league.' });
        return null;
      }
      return { managerId: row.managerId, leagueId: row.leagueId, email: row.email };
    } catch (error) {
      console.error('Unable to verify league manager session.', error);
      res.status(503).json({ error: 'Could not verify league manager access right now.' });
      return null;
    }
  };
  const managerAccessExpiresAt = (league: League): Date => {
    const dates = [
      ...(league.tournamentEventDates || []),
      ...db.matches
        .filter((match) => match.leagueId === league.id)
        .map((match) => match.scheduledDate),
    ].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(`${date}T00:00:00Z`)));
    if (dates.length === 0 && /^\d{4}-\d{2}-\d{2}$/.test(league.startDate)) {
      const start = new Date(`${league.startDate}T00:00:00Z`);
      start.setUTCDate(start.getUTCDate() + Math.max(1, league.totalWeeks || league.gameWeeks || 1) * 7);
      dates.push(start.toISOString().slice(0, 10));
    }
    const sortedDates = dates.sort();
    const end = sortedDates.length > 0
      ? new Date(`${sortedDates[sortedDates.length - 1]}T23:59:59Z`)
      : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    return end.getTime() > Date.now() ? end : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  };
  const requireStripe = (res: express.Response): Stripe | null => {
    if (!stripe) {
      res.status(503).json({ error: 'Stripe payments are not configured on this server.' });
      return null;
    }
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      res.status(503).json({ error: 'Stripe webhook verification is not configured.' });
      return null;
    }
    return stripe;
  };
  const activateHostingCheckout = async (
    paymentClient: Stripe,
    session: Stripe.Checkout.Session,
    pending: HostingSubscription,
    verifiedSubscription?: Stripe.Subscription
  ): Promise<void> => {
    let subscriptionId: string | undefined;
    let currentPeriodEnd: string | undefined;
    if (session.mode === 'subscription') {
      subscriptionId =
        typeof session.subscription === 'string'
          ? session.subscription
          : session.subscription?.id;
      if (!subscriptionId) throw new Error('Organizer subscription checkout has no subscription.');
      const stripeSubscription =
        verifiedSubscription || await paymentClient.subscriptions.retrieve(subscriptionId);
      if (!['active', 'trialing'].includes(stripeSubscription.status)) {
        throw new Error('Organizer subscription is not active in Stripe.');
      }
      const periodEnd = stripeSubscription.items.data[0]?.current_period_end;
      if (!periodEnd) throw new Error('Organizer subscription has no billing period end.');
      currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
    } else if (session.mode !== 'payment' || session.payment_status !== 'paid') {
      throw new Error('Organizer one-time checkout has not been paid.');
    }

    if (pending.billingCycle === 'promo') {
      if (!isValidHostingPromoTerm(pending.billingTermMonths)) {
        throw new Error('The paid promo access term is missing or invalid.');
      }
      const now = Date.now();
      const currentPlan = db.hostingSubscriptions.find((subscription) => {
        if (
          subscription.userId !== pending.userId ||
          subscription === pending ||
          subscription.status !== 'active' ||
          (subscription.startsAt && Date.parse(subscription.startsAt) > now)
        ) return false;
        const end = subscription.expiresAt || subscription.currentPeriodEnd;
        return !end || Date.parse(end) > now;
      });
      let promoStartsAt: string | undefined;
      if (currentPlan?.billingCycle === 'monthly') {
        if (!currentPlan.stripeSubscriptionId) {
          throw new Error('The current monthly plan has no Stripe subscription to schedule for cancellation.');
        }
        let currentStripeSubscription = await paymentClient.subscriptions.retrieve(
          currentPlan.stripeSubscriptionId
        );
        if (['active', 'trialing'].includes(currentStripeSubscription.status)) {
          let periodEnd = currentStripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((left, right) => left - right)[0];
          if (!periodEnd || periodEnd * 1000 <= now) {
            throw new Error('Could not determine when the current monthly plan ends.');
          }
          if (!currentStripeSubscription.cancel_at_period_end) {
            currentStripeSubscription = await paymentClient.subscriptions.update(
              currentStripeSubscription.id,
              { cancel_at_period_end: true }
            );
            periodEnd = currentStripeSubscription.items.data
              .map((item) => item.current_period_end)
              .filter((timestamp) => timestamp > 0)
              .sort((left, right) => left - right)[0] || periodEnd;
          }
          currentPlan.cancelAtPeriodEnd = currentStripeSubscription.cancel_at_period_end;
          promoStartsAt = new Date(periodEnd * 1000).toISOString();
          currentPlan.currentPeriodEnd = promoStartsAt;
          currentPlan.expiresAt = promoStartsAt;
        }
      } else if (currentPlan) {
        const currentPlanEnd = currentPlan.expiresAt || currentPlan.currentPeriodEnd;
        if (currentPlanEnd && Date.parse(currentPlanEnd) > now) {
          promoStartsAt = new Date(currentPlanEnd).toISOString();
        }
      }
      pending.startsAt = promoStartsAt;
      pending.expiresAt = hostingTermExpiry(
        new Date(promoStartsAt || now),
        pending.billingTermMonths!
      );
    }

    const customerId =
      typeof session.customer === 'string' ? session.customer : session.customer?.id;
    pending.status = 'active';
    pending.stripeCustomerId = customerId;
    pending.stripeSubscriptionId = subscriptionId;
    pending.currentPeriodEnd = currentPeriodEnd;
    pending.expiresAt =
      pending.billingCycle === 'monthly'
        ? currentPeriodEnd
        : pending.expiresAt || session.metadata?.expiresAt || pending.expiresAt;
    if (pending.hostingPromoCodeId) {
      const hostingPromo = db.hostingPromoCodes?.find(
        (promo) => promo.id === pending.hostingPromoCodeId
      );
      if (!hostingPromo) throw new Error('Organizer checkout promo code no longer exists.');
      if (!hostingPromo.redeemedByUserIds.includes(pending.userId)) {
        hostingPromo.redeemedByUserIds.push(pending.userId);
      }
    }
    const discountStartedAt = new Date().toISOString();
    for (const perkId of pending.hostPerkIds || []) {
      const perk = db.hostPerks.find(
        (entry) =>
          entry.id === perkId &&
          entry.userId === pending.userId &&
          entry.type === 'discount' &&
          !entry.revokedAt &&
          !entry.startsAt
      );
      if (!perk) continue;
      const expiry = new Date(discountStartedAt);
      expiry.setUTCMonth(expiry.getUTCMonth() + perk.monthsGranted);
      perk.startsAt = discountStartedAt;
      perk.expiresAt = expiry.toISOString();
    }
  };
  const pendingCheckoutPaymentIsProcessing = async (
    paymentClient: Stripe,
    session: Stripe.Checkout.Session,
    subscription?: Stripe.Subscription
  ): Promise<boolean> => {
    let paymentIntentId: string | undefined;
    if (subscription) {
      const latestInvoice = subscription.latest_invoice;
      const invoiceId = typeof latestInvoice === 'string' ? latestInvoice : latestInvoice?.id;
      if (invoiceId) {
        const invoice = await paymentClient.invoices.retrieve(invoiceId, {
          expand: ['payments.data.payment.payment_intent'],
        });
        const paymentIntent = invoice.payments?.data
          .map((invoicePayment) => invoicePayment.payment.payment_intent)
          .find((payment) => Boolean(payment));
        paymentIntentId =
          typeof paymentIntent === 'string' ? paymentIntent : paymentIntent?.id;
      }
    } else {
      const paymentIntent = session.payment_intent;
      paymentIntentId =
        typeof paymentIntent === 'string' ? paymentIntent : paymentIntent?.id;
    }
    if (!paymentIntentId) return false;
    const paymentIntent = await paymentClient.paymentIntents.retrieve(paymentIntentId);
    return paymentIntent.status === 'processing';
  };
  const resolveCompletedHostingCheckout = async (
    paymentClient: Stripe,
    session: Stripe.Checkout.Session,
    pending: HostingSubscription
  ): Promise<'active' | 'processing' | 'retry'> => {
    if (session.status === 'complete' && session.mode === 'subscription' && session.subscription) {
      const stripeSubscriptionId =
        typeof session.subscription === 'string'
          ? session.subscription
          : session.subscription.id;
      const stripeSubscription = await paymentClient.subscriptions.retrieve(stripeSubscriptionId);
      if (['active', 'trialing'].includes(stripeSubscription.status)) {
        await activateHostingCheckout(paymentClient, session, pending, stripeSubscription);
        return 'active';
      }
      if (await pendingCheckoutPaymentIsProcessing(paymentClient, session, stripeSubscription)) {
        return 'processing';
      }
      if (!['canceled', 'incomplete_expired'].includes(stripeSubscription.status)) {
        await paymentClient.subscriptions.cancel(stripeSubscriptionId, {
          invoice_now: false,
          prorate: false,
        });
      }
      pending.stripeSubscriptionId = stripeSubscriptionId;
    } else if (session.status === 'complete' && session.mode === 'payment') {
      if (session.payment_status === 'paid') {
        await activateHostingCheckout(paymentClient, session, pending);
        return 'active';
      }
      if (await pendingCheckoutPaymentIsProcessing(paymentClient, session)) {
        return 'processing';
      }
    }
    pending.status = 'cancelled';
    pending.expiresAt = new Date().toISOString();
    return 'retry';
  };
  const createFreeAgentCheckout = async (
    paymentClient: Stripe,
    player: Player,
    team: Team,
    league: League,
    accountId: string,
    feeOverride?: number
  ): Promise<string> => {
    const feeDue = Math.max(
      0,
      (feeOverride ?? league.entryFeeSolo) - (player.registrationPaidAmount || 0)
    );
    if (feeDue <= 0) throw new Error('There is no unpaid registration balance.');
    const routing = await registrationPaymentRouting(league, feeDue);
    if (player.registrationCheckoutSessionId) {
      const previousSession = await paymentClient.checkout.sessions.retrieve(
        player.registrationCheckoutSessionId
      );
      if (previousSession.status === 'open' && previousSession.url) {
        const sameRouting =
          previousSession.metadata?.stripeDestinationAccountId ===
            routing.metadata.stripeDestinationAccountId &&
          previousSession.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents;
        if (sameRouting) return previousSession.url;
        await paymentClient.checkout.sessions.expire(previousSession.id);
      }
      if (previousSession.status === 'complete') {
        throw new Error('Payment is processing. Refresh your registration shortly.');
      }
    }
    const session = await paymentClient.checkout.sessions.create({
      mode: 'payment',
      payment_intent_data: { ...routing.paymentIntentData, capture_method: 'automatic' },
      customer_email: player.email,
      allowed_payment_method_types: ['card'],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
            unit_amount: Math.round(feeDue * 100),
            product_data: { name: `${league.name} free-agent registration` },
          },
        },
      ],
      metadata: {
        purpose: 'solo_registration_payment',
        playerId: player.id,
        teamId: team.id,
        leagueId: league.id,
        accountEmail: player.email.trim().toLowerCase(),
        accountId,
        ...routing.metadata,
      },
      success_url: `${appBaseUrl()}/programs?registrationPayment=success&registrationPlayerId=${encodeURIComponent(player.id)}`,
      cancel_url: `${appBaseUrl()}/programs?registrationPayment=cancelled`,
    });
    if (!session.url) throw new Error('Stripe did not return a registration payment URL.');
    player.registrationCheckoutSessionId = session.id;
    return session.url;
  };
  const createOnCallPartnerCheckout = async (
    paymentClient: Stripe,
    player: Player,
    team: Team,
    league: League
  ): Promise<string> => {
    const partner = player.onCallPartner;
    if (!partner) throw new Error('On-call partner details are missing.');
    const feeDue = Math.max(0, league.entryFeeSolo / 2 - (partner.partnerSharePaid || 0));
    if (feeDue <= 0) throw new Error('The partner share is already paid.');
    const routing = await registrationPaymentRouting(league, feeDue);
    if (partner.partnerCheckoutSessionId) {
      const previousSession = await paymentClient.checkout.sessions.retrieve(
        partner.partnerCheckoutSessionId
      );
      if (previousSession.status === 'open' && previousSession.url) {
        const sameRouting =
          previousSession.metadata?.stripeDestinationAccountId ===
            routing.metadata.stripeDestinationAccountId &&
          previousSession.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents;
        if (sameRouting) return previousSession.url;
        await paymentClient.checkout.sessions.expire(previousSession.id);
      }
      if (previousSession.status === 'complete') {
        throw new Error('Partner payment is processing. Refresh the registration shortly.');
      }
    }
    const session = await paymentClient.checkout.sessions.create({
      mode: 'payment',
      payment_intent_data: { ...routing.paymentIntentData, capture_method: 'automatic' },
      customer_email: partner.partnerEmail,
      allowed_payment_method_types: ['card'],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
            unit_amount: Math.round(feeDue * 100),
            product_data: { name: `${league.name} on-call partner registration` },
          },
        },
      ],
      metadata: {
        purpose: 'on_call_partner_payment',
        playerId: player.id,
        teamId: team.id,
        leagueId: league.id,
        partnerEmail: partner.partnerEmail.trim().toLowerCase(),
        partnerInviteToken: partner.partnerInviteToken || '',
        ...routing.metadata,
      },
      success_url: `${appBaseUrl()}/programs?onCallPayment=success&registrationPlayerId=${encodeURIComponent(player.id)}`,
      cancel_url: `${appBaseUrl()}/programs?onCallPayment=cancelled`,
    });
    if (!session.url) throw new Error('Stripe did not return an on-call partner payment URL.');
    partner.partnerCheckoutSessionId = session.id;
    return session.url;
  };
  const teamMeetsMinimumRoster = (team: Team, league: League) => {
    const rosterCount = db.players.filter((player) => player.teamId === team.id).length;
    return rosterCount >= Math.max(1, league.minPlayersToConfirm || 1);
  };
  const pruneExpiredCommunityPosts = (): boolean => {
    const retentionDays = db.communityRetentionDays ?? 0;
    if (retentionDays === 0) return false;
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const previousPosts = db.newsPosts || [];
    const retainedPosts = previousPosts.filter((post) => {
      const createdAt = Date.parse(post.createdAt);
      return !Number.isFinite(createdAt) || createdAt >= cutoff;
    });
    if (retainedPosts.length === previousPosts.length) return false;
    db.newsPosts = retainedPosts;
    return true;
  };
  const setTeamConfirmation = (team: Team, league: League) => {
    team.isConfirmed =
      teamMeetsMinimumRoster(team, league) &&
      Math.max(0, Number(team.amountPaid) || 0) >= Math.max(0, Number(team.totalFee) || 0);
  };
  const pendingPaidCapacityClaims = new Map<string, string>();
  const teamsTakingCapacity = (leagueId: string, exceptTeamId?: string): Team[] =>
    db.teams.filter(
      (team) =>
        team.leagueId === leagueId &&
        team.id !== exceptTeamId &&
        !team.registrationUnavailable &&
        !(
          team.registrationStatus === 'Pending Payment' &&
          team.captainRegistrationSessionId &&
          (team.amountPaid || 0) <= 0
        )
    );
  const teamCapacityCount = (leagueId: string, exceptTeamId?: string): number =>
    teamsTakingCapacity(leagueId, exceptTeamId).length +
    Array.from(pendingPaidCapacityClaims.entries()).filter(
      ([teamId, claimedLeagueId]) => claimedLeagueId === leagueId && teamId !== exceptTeamId
    ).length;
  const competitionCategory = (league: League): 'pickup' | 'event' | 'tournament' | 'league' =>
    isPickupTournamentFormat(league.tournamentEventFormat)
      ? 'pickup'
      : league.tournamentEventFormat === 'two-team-event'
        ? 'event'
        : league.leagueType === 'Tournament'
          ? 'tournament'
          : 'league';
  const pickupPlayerCount = (leagueId: string): number =>
    db.players.filter(
      (player) =>
        player.leagueId === leagueId &&
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable
    ).reduce((count, player) => count + (player.onCallPartner ? 2 : 1), 0);
  const pickupPositionCount = (leagueId: string, position: Player['position']): number =>
    db.players.filter(
      (player) =>
        player.leagueId === leagueId &&
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
        (position === 'GK' ? player.position === 'GK' : player.position !== 'GK')
    ).reduce((count, player) => count + (player.onCallPartner ? 2 : 1), 0);
  const pickupCapacityReached = (
    league: League,
    position?: Player['position'],
    additionalPlayers = 0
  ): boolean => {
    const playerLimit = league.maxPlayers ?? 14;
    const totalWouldExceed =
      additionalPlayers > 0
        ? pickupPlayerCount(league.id) + additionalPlayers > playerLimit
        : pickupPlayerCount(league.id) >= playerLimit;
    const positionCap =
      position === 'GK' ? league.pickupGoalkeeperCap : league.pickupOutfieldCap;
    const positionWouldExceed =
      position && positionCap !== undefined && positionCap !== null
        ? additionalPlayers > 0
          ? pickupPositionCount(league.id, position) + additionalPlayers > positionCap
          : pickupPositionCount(league.id, position) >= positionCap
        : false;
    return totalWouldExceed || positionWouldExceed;
  };
  const acceptFreeAgentFriendInvite = (
    invite: FreeAgentFriendInvite,
    paymentIntentId?: string
  ) => {
    const inviter = db.players.find((player) => player.id === invite.inviterPlayerId);
    const league = db.leagues.find((entry) => entry.id === invite.leagueId);
    if (!inviter || !league) throw new Error('Inviting free agent or league not found.');
    if (
      inviter.registrationStatus !== 'Complete' ||
      (inviter.registrationPaidAmount ?? 0) < invite.selfFee
    ) {
      throw new Error('The inviting player must complete their own paid registration first.');
    }

    let targetTeam = db.teams.find(
      (team) =>
        team.id === invite.inviterTeamId &&
        evaluateTeamRosterAddition(
          team,
          league,
          teamRosterWithReservations(team.id),
          invite.friendGender
        ).allowed
    );
    if (!targetTeam) {
      targetTeam = db.teams.find((team) => {
        if (team.leagueId !== league.id) return false;
        const squadSize = db.players.filter((player) => player.teamId === team.id).length;
        return (
          (team.name.toLowerCase().includes('house') || squadSize < (league.rosterMaxCap || 11)) &&
          evaluateTeamRosterAddition(
            team,
            league,
            teamRosterWithReservations(team.id),
            invite.friendGender
          ).allowed
        );
      });
    }

    let createdTargetTeam = false;
    if (!targetTeam) {
      targetTeam = {
        id: uid('tm'),
        leagueId: league.id,
        name: `House Free Agents ${db.teams.filter((team) => team.leagueId === league.id).length + 1}`,
        tag: 'HFA',
        captainId: inviter.id,
        captainName: inviter.name,
        kitColor: '#10B981',
        kitColorName: 'Emerald',
        awayKitColor: '#FFFFFF',
        awayKitColorName: 'Away White',
        badgeStyle: 'Circle',
        bio: 'Free Agent House Squad',
        rosterLimit: league.rosterMaxCap || 11,
        rosterRevision: 0,
        rosterChemistrySince: new Date().toISOString(),
        seasonObjectiveTitle: 'Build Momentum',
        seasonObjectiveDescription: 'Earn at least one point with a draw or win.',
        standbyWaitlist: [],
        splitPayCode: 'HOUSE' + Math.floor(10 + Math.random() * 89),
        splitTargetPlayers: 10,
        totalFee: league.entryFeeTeam,
        amountPaid: 0,
        paymentMode: 'split',
        registrationPaymentsRequireStripe: league.entryFeeTeam > 0,
      };
      createdTargetTeam = true;
    }

    const evalRes = evaluateTeamRosterAddition(
      targetTeam,
      league,
      teamRosterWithReservations(targetTeam.id),
      invite.friendGender
    );
    if (!evalRes.allowed) throw new Error(evalRes.reason);
    if (evalRes.shouldAutoFlipTo4M7F) {
      targetTeam.customMaleCap = 4;
      targetTeam.customFemaleCap = 7;
      targetTeam.autoFlippedCoEd = true;
    }

    const nowIso = new Date().toISOString();
    const friendPlayer: Player = {
      id: uid('pl'),
      name: invite.friendName,
      email:
        invite.friendEmail ||
        `${invite.friendName.toLowerCase().replace(/[^a-z]/g, '')}@pitchpot.io`,
      teamId: targetTeam.id,
      leagueId: league.id,
      position: invite.friendPosition,
      gender: invite.friendGender,
      jerseyNumber: db.players.filter((player) => player.teamId === targetTeam!.id).length + 4,
      skillRating: league.skillLevel,
      isCaptain: false,
      isFreeAgent: true,
      availableToSub: true,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: nowIso,
      lastMarketActionAt: nowIso,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: true,
      waiverSignedAt: nowIso,
      waiverSignatureName: invite.friendName,
      registrationPaidAmount: invite.friendFee,
      registrationPaymentIntentId: paymentIntentId,
      paidByPlayerId: inviter.id,
      registrationStatus: 'Complete',
      registrationCompletedAt: nowIso,
    };

    inviter.registrationPaidAmount = Math.max(
      invite.selfFee,
      inviter.registrationPaidAmount ?? 0
    ) + invite.friendFee;
    inviter.registrationCompletedAt = inviter.registrationCompletedAt || nowIso;
    targetTeam.amountPaid = Math.min(targetTeam.totalFee, targetTeam.amountPaid + invite.friendFee);
    if (targetTeam.amountPaid >= targetTeam.totalFee) {
      targetTeam.registrationStatus = 'Complete';
      targetTeam.registrationCompletedAt = targetTeam.registrationCompletedAt || nowIso;
    }
    invite.status = 'Accepted';
    invite.acceptedAt = nowIso;
    invite.totalIfAccepted = inviter.registrationPaidAmount;
    invite.paymentIntentId = paymentIntentId;
    if (createdTargetTeam) db.teams.push(targetTeam);
    db.players.push(friendPlayer);
    if (!createdTargetTeam) markTeamRosterChanged(targetTeam, nowIso);
    setTeamConfirmation(targetTeam, league);
    db.doneDeals.unshift({
      id: uid('dd'),
      leagueId: league.id,
      kind: 'free_agent',
      summary: `${invite.friendName} accepted ${inviter.name}'s Free Agent invite`,
      details: `Pay-for-Both confirmed: ${inviter.name} paid $${invite.selfFee} (self) + $${invite.friendFee} (friend) = $${inviter.registrationPaidAmount} total`,
      timestamp: nowIso,
    });
    return { inviter, friendPlayer };
  };
  const teamUnallocatedFee = (team: Team) => {
    const pendingPlayerShares = db.players
      .filter((player) => player.teamId === team.id && player.registrationStatus === 'Pending Payment')
      .reduce((total, player) => {
        const expectedShare =
          team.paymentMode === 'full' && player.isCaptain
            ? team.totalFee
            : Math.round((team.totalFee / Math.max(1, team.splitTargetPlayers)) * 100) / 100;
        return total + Math.max(0, expectedShare - (player.registrationPaidAmount || 0));
      }, 0);
    const pendingInviteShares = db.teamInvites
      .filter(
        (invite) =>
          invite.teamId === team.id &&
          invite.source === 'program-registration' &&
          (invite.status === 'Pending' || invite.status === 'Payment Pending')
      )
      .reduce((total, invite) => total + Math.max(0, invite.feeDue || 0), 0);
    return Math.max(
      0,
      Math.round((team.totalFee - team.amountPaid - pendingPlayerShares - pendingInviteShares) * 100) / 100
    );
  };
  const remainingTeamGames = (teamId: string, leagueId: string) =>
    db.matches.filter(
      (match) =>
        match.leagueId === leagueId &&
        match.status === 'Scheduled' &&
        (match.stage === 'Regular' || match.stage === 'Group') &&
        (match.homeTeamId === teamId || match.awayTeamId === teamId)
    ).length;
  const teamRosterWithReservations = (
    teamId: string,
    excludedInviteId?: string,
    fillingOpeningId?: string
  ): Pick<Player, 'gender'>[] => {
    const replacementPlayerIds = new Set(
      (db.rosterOpenings || [])
        .filter((opening) => opening.teamId === teamId && opening.status === 'Open')
        .map((opening) => opening.replacementPlayerId)
        .filter((playerId): playerId is string => Boolean(playerId))
    );
    const roster: Pick<Player, 'gender'>[] = db.players
      .filter((player) => player.teamId === teamId && !replacementPlayerIds.has(player.id))
      .map((player) => ({ gender: player.gender }));
    const pendingInvites = db.teamInvites.filter(
      (invite) =>
        invite.teamId === teamId &&
        invite.id !== excludedInviteId &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
    );
    pendingInvites.forEach((invite) => roster.push({ gender: invite.invitedGender }));

    (db.rosterOpenings || [])
      .filter((opening) => opening.teamId === teamId && opening.status === 'Open')
      .forEach((opening) => {
        const alreadyJoined = opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0);
        const pendingForOpening = pendingInvites.filter(
          (invite) => invite.rosterOpeningId === opening.id
        ).length;
        const currentPlayerUsesOpening = opening.id === fillingOpeningId ? 1 : 0;
        const unreservedSlots = Math.max(
          0,
          Math.max(1, opening.playersNeeded ?? 1) -
            alreadyJoined -
            pendingForOpening -
            currentPlayerUsesOpening
        );
        for (let index = 0; index < unreservedSlots; index += 1) {
          roster.push({ gender: opening.gender });
        }
      });
    return roster;
  };
  const canReplaceInactivePlayer = (player: Player, team: Team, league: League): boolean => {
    const completedMatches = db.matches
      .filter(
        (match) =>
          match.leagueId === league.id &&
          match.status === 'Final' &&
          (match.stage === 'Regular' || match.stage === 'Group') &&
          (match.homeTeamId === team.id || match.awayTeamId === team.id)
      )
      .sort((left, right) => right.week - left.week);
    if (player.gamesPlayed === 0 && completedMatches.length >= 1) return true;
    const latestTwo = completedMatches.slice(0, 2);
    return latestTwo.length === 2 && latestTwo.every(
      (match) => !db.rsvps.some((rsvp) => rsvp.matchId === match.id && rsvp.playerId === player.id)
    );
  };
  const releaseReplacedPlayer = (opening: TeamRosterOpening, team: Team, now: string): void => {
    if (!opening.replacementPlayerId) return;
    const replacedPlayer = db.players.find(
      (player) => player.id === opening.replacementPlayerId && player.teamId === team.id
    );
    if (!replacedPlayer) return;
    replacedPlayer.teamId = '';
    replacedPlayer.isFreeAgent = true;
    replacedPlayer.isCaptain = false;
    replacedPlayer.isViceCaptain = false;
    replacedPlayer.registrationCancelledAt = now;
    markTeamRosterChanged(team, now);
  };
  const teamBalanceChargeLocks = new Set<string>();
  const collectLeagueTeamBalances = async (
    league: League,
    paymentClient: Stripe,
    attemptDate: string
  ): Promise<Array<{ teamId: string; teamName: string; status: string; amount?: number; error?: string }>> => {
    const results: Array<{ teamId: string; teamName: string; status: string; amount?: number; error?: string }> = [];
    for (const team of db.teams.filter((entry) => entry.leagueId === league.id)) {
      setTeamConfirmation(team, league);
      if (!teamMeetsMinimumRoster(team, league)) {
        results.push({ teamId: team.id, teamName: team.name, status: 'below-minimum-roster' });
        continue;
      }
      if (team.seasonFeeSettled || team.amountPaid >= team.totalFee) {
        team.seasonFeeSettled = true;
        results.push({ teamId: team.id, teamName: team.name, status: 'already-settled' });
        continue;
      }
      if (team.lastBalanceCollectionAttemptDate === attemptDate) {
        results.push({ teamId: team.id, teamName: team.name, status: 'already-attempted' });
        continue;
      }
      if (teamBalanceChargeLocks.has(team.id)) {
        results.push({ teamId: team.id, teamName: team.name, status: 'payment-in-progress' });
        continue;
      }
      const amountDue = Math.round((team.totalFee - team.amountPaid) * 100) / 100;
      teamBalanceChargeLocks.add(team.id);
      try {
        const routing = await registrationPaymentRouting(league, amountDue);
        if (team.balanceCheckoutSessionId && team.balanceCheckoutAmountCents === Math.round(amountDue * 100)) {
          const checkout = await paymentClient.checkout.sessions.retrieve(team.balanceCheckoutSessionId);
          const sameRouting =
            checkout.metadata?.stripeDestinationAccountId === routing.metadata.stripeDestinationAccountId &&
            checkout.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents;
          if ((checkout.status === 'open' || checkout.status === 'complete') && sameRouting) {
            results.push({ teamId: team.id, teamName: team.name, status: 'checkout-pending', amount: amountDue });
            continue;
          }
          if (checkout.status === 'open') await paymentClient.checkout.sessions.expire(checkout.id);
        }
        if (!team.stripeCustomerId || !team.stripePaymentMethodId) {
          team.lastBalanceCollectionAttemptDate = attemptDate;
          results.push({
            teamId: team.id,
            teamName: team.name,
            status: 'payment-method-missing',
            amount: amountDue,
          });
          continue;
        }
        const intent = await paymentClient.paymentIntents.create(
          {
            ...routing.paymentIntentData,
            amount: Math.round(amountDue * 100),
            currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
            customer: team.stripeCustomerId,
            payment_method: team.stripePaymentMethodId,
            off_session: true,
            confirm: true,
            description: `${league.name} team fee — ${team.name}`,
            metadata: { leagueId: league.id, teamId: team.id, ...routing.metadata },
          },
          {
            idempotencyKey: `team-balance-${league.id}-${team.id}-${attemptDate}-${team.stripePaymentMethodId}-${routing.metadata.platformFeeAmountCents || 'none'}-${routing.metadata.stripeDestinationAccountId || 'platform'}`,
          }
        );
        if (intent.status !== 'succeeded') {
          throw new Error(`Stripe payment status: ${intent.status}`);
        }
        team.amountPaid = Math.min(team.totalFee, team.amountPaid + amountDue);
        team.captainPaymentIntentId = intent.id;
        team.seasonFeeSettled = team.amountPaid >= team.totalFee;
        team.registrationStatus = team.seasonFeeSettled ? 'Complete' : 'Pending Payment';
        team.registrationCompletedAt = team.seasonFeeSettled
          ? team.registrationCompletedAt || new Date().toISOString()
          : undefined;
        team.lastBalanceCollectionAttemptDate = attemptDate;
        setTeamConfirmation(team, league);
        results.push({ teamId: team.id, teamName: team.name, status: 'charged', amount: amountDue });
      } catch (error) {
        team.lastBalanceCollectionAttemptDate = attemptDate;
        const message = error instanceof Error ? error.message : 'Stripe payment failed.';
        console.error(`Team balance payment failed for team ${team.id}.`, error);
        results.push({ teamId: team.id, teamName: team.name, status: 'payment-failed', amount: amountDue, error: message });
      } finally {
        teamBalanceChargeLocks.delete(team.id);
      }
    }
    saveDatabase(db);
    return results;
  };
  const collectDueLeagueBalances = async () => {
    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return;
    const today = new Date().toISOString().slice(0, 10);
    for (const league of db.leagues) {
      if (!league.teamBalanceDueDate || league.teamBalanceDueDate > today) continue;
      const paymentClient = stripe;
      await collectLeagueTeamBalances(league, paymentClient, today);
    }
  };
  const notifyWaitlistForLeague = async (
    league: League,
    event: 'posted' | 'started'
  ): Promise<{
    status: 'sent' | 'partial' | 'failed' | 'not-configured' | 'none';
    sent: number;
    failed: number;
    pending: number;
  }> => {
    const eventKey = `${event}:${league.id}`;
    const recipients = new Map<string, LeagueDatabase['waitlist']>();
    db.waitlist
      .filter(
        (entry) =>
          (!entry.leagueId || entry.leagueId === league.id) &&
          !entry.notifiedEvents?.includes(eventKey)
      )
      .forEach((entry) => {
        const email = entry.email.trim().toLowerCase();
        const entries = recipients.get(email) || [];
        entries.push(entry);
        recipients.set(email, entries);
      });

    if (recipients.size === 0) {
      return { status: 'none', sent: 0, failed: 0, pending: 0 };
    }
    if (!isSmtpConfigured()) {
      return { status: 'not-configured', sent: 0, failed: 0, pending: recipients.size };
    }

    const subject =
      event === 'posted'
        ? `New Ball Out Soccer league: ${league.name}`
        : `${league.name} is now live`;
    let sent = 0;
    let failed = 0;
    for (const [email, entries] of recipients) {
      const greeting = entries[0]?.name.trim() || 'there';
      try {
        await sendAppEmail({
          to: email,
          subject,
          html:
            event === 'posted'
              ? `<p>Hi ${escapeHtml(greeting)},</p><p>A new Ball Out Soccer ${escapeHtml(league.leagueType.toLowerCase())} has been posted: <strong>${escapeHtml(league.name)}</strong>.</p><p>${escapeHtml(league.city)} · ${escapeHtml(league.dayOfWeek)} · ${escapeHtml(league.format)} · ${escapeHtml(league.startDate)}</p><p><a href="${escapeHtml(appBaseUrl())}">View league details</a></p>`
              : `<p>Hi ${escapeHtml(greeting)},</p><p><strong>${escapeHtml(league.name)}</strong> is now live and running.</p><p>${escapeHtml(league.city)} · ${escapeHtml(league.dayOfWeek)} · ${escapeHtml(league.format)}</p><p><a href="${escapeHtml(appBaseUrl())}">View league details</a></p>`,
        });
        entries.forEach((entry) => {
          entry.notifiedEvents = [...(entry.notifiedEvents || []), eventKey];
        });
        sent += 1;
      } catch (error) {
        failed += 1;
        console.error(`Waitlist notification delivery failed for league ${league.id}.`, error);
      }
    }
    if (sent > 0) saveDatabase(db);
    return {
      status: failed > 0 ? (sent > 0 ? 'partial' : 'failed') : 'sent',
      sent,
      failed,
      pending: recipients.size,
    };
  };
  const notifyCapacityWaitlistForLeague = async (
    league: League,
    openedPosition?: Player['position']
  ): Promise<'sent' | 'not-configured' | 'none' | 'failed'> => {
    const pickup = isPickupTournamentFormat(league.tournamentEventFormat);
    const available =
      pickup
        ? !pickupCapacityReached(league, openedPosition)
        : teamCapacityCount(league.id) < Math.max(0, league.maxTeams);
    if (!available) return 'none';
    const entry = db.waitlist
      .filter(
        (candidate) =>
          candidate.leagueId === league.id &&
          candidate.kind === 'capacity' &&
          candidate.status === 'waiting' &&
          (pickup
            ? candidate.entryType === 'Solo Player' &&
              (!openedPosition || candidate.position === openedPosition)
            : candidate.entryType === 'Team Captain')
      )
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
    if (!entry) return 'none';
    if (!isSmtpConfigured()) return 'not-configured';

    const mode = entry.entryType === 'Solo Player' ? 'solo' : 'team';
    const href = `${appBaseUrl()}/programs?register=${encodeURIComponent(league.id)}&mode=${mode}`;
    try {
      await sendAppEmail({
        to: entry.email,
        subject: `A spot is open in ${league.name}`,
        html: `<p>Hi ${escapeHtml(entry.name)},</p><p>A spot has opened in <strong>${escapeHtml(league.name)}</strong>. This email does not reserve the spot; registration is first come, first served.</p><p><a href="${escapeHtml(href)}">Continue registration</a></p>`,
      });
      entry.status = 'notified';
      entry.notifiedAt = new Date().toISOString();
      saveDatabase(db);
      return 'sent';
    } catch (error) {
      console.error(`Capacity waitlist notification failed for ${league.id}.`, error);
      return 'failed';
    }
  };
  const rosterOpeningForInvite = (invite: TeamInvite) =>
    invite.source === 'open-roster'
      ? (db.rosterOpenings || []).find(
          (opening) => opening.id === invite.rosterOpeningId && opening.teamId === invite.teamId
        )
      : undefined;
  const closeRosterOpeningSlotForInvite = (invite: TeamInvite, playerId: string) => {
    if (invite.source !== 'open-roster') return;
    const opening = rosterOpeningForInvite(invite);
    if (!opening) throw new Error('The open roster request for this invitation no longer exists.');
    opening.playersJoined = (opening.playersJoined ?? 0) + 1;
    opening.filledPlayerIds = [...(opening.filledPlayerIds || []), playerId];
    opening.filledByPlayerId = opening.filledPlayerIds[0];
    opening.gamesRemaining = remainingTeamGames(opening.teamId, opening.leagueId);
    opening.status =
      opening.playersJoined >= Math.max(1, opening.playersNeeded ?? 1) ? 'Filled' : 'Open';
  };
  const registrationInvitePlayer = (
    invite: TeamInvite,
    team: Team,
    league: League,
    nowIso: string
  ): Player => ({
    id: uid('pl'),
    name: invite.invitedName,
    email: invite.invitedEmail || '',
    teamId: team.id,
    leagueId: league.id,
    position: invite.position,
    gender: invite.invitedGender,
    jerseyNumber: db.players.filter((player) => player.teamId === team.id).length + 4,
    skillRating: league.skillLevel,
    isCaptain: false,
    gamesPlayed: 0,
    goals: 0,
    assists: 0,
    cleanSheets: 0,
    wins: 0,
    yellowCards: 0,
    redCards: 0,
    suspendedNextMatch: false,
    motmAwards: 0,
    joinedTeamAt: nowIso,
    lastMarketActionAt: nowIso,
    marketListing: null,
    loansUsedThisSeason: 0,
    activeLoanId: null,
    waiverSigned: Boolean(invite.waiverSignedAt && invite.waiverSignatureName?.trim()),
    waiverSignedAt: invite.waiverSignedAt,
    waiverSignatureName: invite.waiverSignatureName || '',
    dateOfBirth: invite.invitedDateOfBirth,
    registrationPaidAmount: invite.feeDue || 0,
    registrationStatus: 'Complete',
    registrationCompletedAt: nowIso,
  });
  const appBaseUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

  app.post('/api/auth/register', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ error: 'Database authentication is not configured.' });
    }
    const { email, password, accountType } = req.body as {
      email?: string;
      password?: string;
      accountType?: 'player' | 'host';
    };
    if (accountType !== undefined && accountType !== 'player' && accountType !== 'host') {
      return res.status(400).json({ error: 'Choose a valid account type.' });
    }
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!password || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Use a password between 8 and 128 characters.' });
    }
    try {
      const pool = getMariaDbPool();
      const [existingUsers] = await pool.execute<RowDataPacket[]>(
        'SELECT id FROM ball_out_users WHERE email = ? LIMIT 1',
        [normalizedEmail]
      );
      if (existingUsers.length > 0) {
        return res.status(409).json({
          error: 'An account with this email already exists. Sign in instead.',
          signInRequired: true,
          email: normalizedEmail,
        });
      }

      const userId = randomBytes(16).toString('hex');
      const passwordHash = await hashPassword(password);
      const role = accountType === 'host' ? 'host-admin' : 'user';
      await pool.execute(
        `INSERT INTO ball_out_users
          (id, email, password_hash, email_verified_at, verification_code_hash,
           verification_expires_at, verification_sent_at, role)
         VALUES (?, ?, ?, UTC_TIMESTAMP(), NULL, NULL, NULL, ?)`,
        [
          userId,
          normalizedEmail,
          passwordHash,
          role,
        ]
      );
      const token = await createAuthSession(userId);
      setSessionCookie(res, token);
      return res.status(201).json({
        ok: true,
        token,
        user: {
          id: userId,
          email: normalizedEmail,
          emailVerified: true,
          role: getAccountRole(role),
        },
      });
    } catch (error) {
      console.error('Unable to create a database account.', error);
      return res.status(503).json({ error: 'Unable to create your account right now. Please try again.' });
    }
  });

  app.post('/api/auth/resend-verification', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ error: 'Database authentication is not configured.' });
    }
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    try {
      const pool = getMariaDbPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT id, email_verified_at,
                verification_sent_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE) AS recently_sent
         FROM ball_out_users WHERE email = ? LIMIT 1`,
        [normalizedEmail]
      );
      const account = rows[0] as
        | (RowDataPacket & { id: string; email_verified_at: Date | null; recently_sent: number })
        | undefined;
      if (!account || account.email_verified_at) {
        return res.json({ ok: true, message: 'If that account needs verification, a code has been sent.' });
      }
      if (account.recently_sent) {
        return res.status(429).json({ error: 'Wait one minute before requesting another verification code.' });
      }

      const code = String(randomInt(100000, 1000000));
      await pool.execute(
        `UPDATE ball_out_users
         SET verification_code_hash = ?,
             verification_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE),
             verification_attempts = 0
         WHERE id = ?`,
        [hashAuthValue(code), account.id]
      );
      let deliveryMethod: VerificationDeliveryMethod;
      try {
        deliveryMethod = await sendEmailVerification(normalizedEmail, code);
      } catch (error) {
        console.error('Unable to resend the account verification email.', error);
        return res.status(502).json({
          error: error instanceof Error ? error.message : 'Unable to send a verification code right now. Please try again.',
        });
      }
      await pool.execute(
        'UPDATE ball_out_users SET verification_sent_at = UTC_TIMESTAMP() WHERE id = ? AND email_verified_at IS NULL',
        [account.id]
      );
      return res.json({
        ok: true,
        message:
          deliveryMethod === 'local-console'
            ? 'Local development: check the server terminal for the verification code.'
            : 'If that account needs verification, a code has been sent.',
      });
    } catch (error) {
      console.error('Unable to resend the account verification email.', error);
      return res.status(503).json({ error: 'Unable to resend a verification code right now. Please try again.' });
    }
  });

  app.post('/api/auth/request-password-reset', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ error: 'Database authentication is not configured.' });
    }
    if (!isSmtpConfigured() && !LOCAL_EMAIL_VERIFICATION_FALLBACK) {
      return res.status(503).json({ error: 'Password recovery email is not configured. Set the SMTP environment variables.' });
    }
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const genericMessage = 'If an account exists for this email, password reset instructions have been sent.';
    const pool = getMariaDbPool();
    let connection: PoolConnection | undefined;
    let accountId: string | null = null;
    let code: string | null = null;
    let codeHash: string | null = null;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [users] = await connection.execute<RowDataPacket[]>(
        'SELECT id FROM ball_out_users WHERE email = ? LIMIT 1 FOR UPDATE',
        [normalizedEmail]
      );
      if (users.length === 0) {
        await connection.commit();
        return res.json({ ok: true, message: genericMessage });
      }

      accountId = String((users[0] as RowDataPacket & { id: string }).id);
      const [resetRows] = await connection.execute<RowDataPacket[]>(
        `SELECT sent_at > DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE) AS recently_sent
         FROM ball_out_password_resets WHERE user_id = ? LIMIT 1`,
        [accountId]
      );
      const reset = resetRows[0] as (RowDataPacket & { recently_sent: number }) | undefined;
      if (reset && Number(reset.recently_sent)) {
        await connection.commit();
        return res.json({ ok: true, message: genericMessage });
      }

      code = String(randomInt(100000, 1000000));
      codeHash = hashAuthValue(code);
      await connection.execute(
        `INSERT INTO ball_out_password_resets
           (user_id, code_hash, expires_at, sent_at, attempts, reset_token_hash, reset_token_expires_at)
         VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE), UTC_TIMESTAMP(), 0, NULL, NULL)
         ON DUPLICATE KEY UPDATE
           code_hash = VALUES(code_hash),
           expires_at = VALUES(expires_at),
           sent_at = VALUES(sent_at),
           attempts = 0,
           reset_token_hash = NULL,
           reset_token_expires_at = NULL`,
        [accountId, codeHash]
      );
      await connection.commit();
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error('Unable to roll back password reset preparation.', rollbackError);
        }
      }
      console.error('Unable to prepare a password reset code.', error);
      return res.status(503).json({ error: 'Unable to start password recovery right now. Please try again.' });
    } finally {
      connection?.release();
    }

    if (accountId && code) {
      try {
        if (isSmtpConfigured()) {
          await sendAppEmail({
            to: normalizedEmail,
            subject: 'Reset your Ball Out Soccer password',
            html: `<p>Your Ball Out Soccer password reset code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:6px">${code}</p><p>This code expires in 15 minutes. If you did not request a password reset, you can ignore this email.</p>`,
          });
        } else {
          console.warn('Password reset email was not delivered. Using the local-development reset code below instead.');
          console.info(`[LOCAL PASSWORD RESET CODE] ${normalizedEmail}: ${code}`);
        }
      } catch (error) {
        console.error('Unable to deliver the password reset email.', error);
        try {
          await pool.execute(
            `UPDATE ball_out_password_resets
             SET code_hash = NULL, expires_at = NULL
             WHERE user_id = ? AND code_hash = ?`,
            [accountId, codeHash]
          );
        } catch (invalidateError) {
          console.error('Unable to invalidate the undelivered password reset code.', invalidateError);
        }
        return res.status(502).json({ error: 'Could not send the password reset email. Please try again later.' });
      }
    }
    return res.json({ ok: true, message: genericMessage });
  });

  app.post('/api/auth/verify-password-reset-code', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ error: 'Database authentication is not configured.' });
    }
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the six-digit password reset code.' });
    }

    const pool = getMariaDbPool();
    let connection: PoolConnection | undefined;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [users] = await connection.execute<RowDataPacket[]>(
        'SELECT id FROM ball_out_users WHERE email = ? LIMIT 1 FOR UPDATE',
        [normalizedEmail]
      );
      const user = users[0] as (RowDataPacket & { id: string }) | undefined;
      if (!user) {
        await connection.commit();
        return res.status(400).json({ error: 'That code is invalid or expired. Request a new one and try again.' });
      }

      const [resetRows] = await connection.execute<RowDataPacket[]>(
        `SELECT code_hash, attempts, reset_token_hash,
                expires_at > UTC_TIMESTAMP() AS code_is_valid
         FROM ball_out_password_resets WHERE user_id = ? LIMIT 1 FOR UPDATE`,
        [user.id]
      );
      const reset = resetRows[0] as
        | (RowDataPacket & {
            code_hash: string | null;
            attempts: number;
            reset_token_hash: string | null;
            code_is_valid: number;
          })
        | undefined;
      if (
        !reset?.code_hash ||
        reset.reset_token_hash ||
        !Number(reset.code_is_valid) ||
        Number(reset.attempts) >= 5
      ) {
        await connection.commit();
        return res.status(400).json({ error: 'That code is invalid or expired. Request a new one and try again.' });
      }

      const providedHash = Buffer.from(hashAuthValue(code), 'hex');
      const savedHash = Buffer.from(reset.code_hash, 'hex');
      if (providedHash.length !== savedHash.length || !timingSafeEqual(providedHash, savedHash)) {
        await connection.execute(
          'UPDATE ball_out_password_resets SET attempts = attempts + 1 WHERE user_id = ?',
          [user.id]
        );
        await connection.commit();
        return res.status(400).json({ error: 'That code is invalid or expired. Request a new one and try again.' });
      }

      const resetToken = randomBytes(32).toString('base64url');
      await connection.execute(
        `UPDATE ball_out_password_resets
         SET reset_token_hash = ?,
             reset_token_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE)
         WHERE user_id = ?`,
        [hashAuthValue(resetToken), user.id]
      );
      await connection.commit();
      return res.json({ ok: true, resetToken });
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error('Unable to roll back password reset code verification.', rollbackError);
        }
      }
      console.error('Unable to verify the password reset code.', error);
      return res.status(503).json({ error: 'Unable to verify the reset code right now. Please try again.' });
    } finally {
      connection?.release();
    }
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ error: 'Database authentication is not configured.' });
    }
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const resetToken = String(req.body?.resetToken || '');
    const password = String(req.body?.password || '');
    const confirmPassword = String(req.body?.confirmPassword || '');
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!/^[A-Za-z0-9_-]{43}$/.test(resetToken)) {
      return res.status(400).json({ error: 'Verify the emailed code before choosing a new password.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Use a password between 8 and 128 characters.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'The passwords do not match.' });
    }

    const pool = getMariaDbPool();
    let connection: PoolConnection | undefined;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [users] = await connection.execute<RowDataPacket[]>(
        'SELECT id FROM ball_out_users WHERE email = ? LIMIT 1 FOR UPDATE',
        [normalizedEmail]
      );
      const user = users[0] as (RowDataPacket & { id: string }) | undefined;
      if (!user) {
        await connection.commit();
        return res.status(400).json({ error: 'Your reset session is invalid or expired. Request a new code and try again.' });
      }

      const [resetRows] = await connection.execute<RowDataPacket[]>(
        `SELECT reset_token_hash,
                reset_token_expires_at > UTC_TIMESTAMP() AS token_is_valid
         FROM ball_out_password_resets WHERE user_id = ? LIMIT 1 FOR UPDATE`,
        [user.id]
      );
      const reset = resetRows[0] as
        | (RowDataPacket & { reset_token_hash: string | null; token_is_valid: number })
        | undefined;
      const providedHash = Buffer.from(hashAuthValue(resetToken), 'hex');
      const savedHash = reset?.reset_token_hash
        ? Buffer.from(reset.reset_token_hash, 'hex')
        : Buffer.alloc(0);
      if (
        !reset?.reset_token_hash ||
        !Number(reset.token_is_valid) ||
        providedHash.length !== savedHash.length ||
        !timingSafeEqual(providedHash, savedHash)
      ) {
        await connection.commit();
        return res.status(400).json({ error: 'Your reset session is invalid or expired. Request a new code and try again.' });
      }

      const passwordHash = await hashPassword(password);
      await connection.execute(
        `UPDATE ball_out_users
         SET password_hash = ?, login_failed_attempts = 0, login_locked_until = NULL
         WHERE id = ?`,
        [passwordHash, user.id]
      );
      await connection.execute('DELETE FROM ball_out_password_resets WHERE user_id = ?', [user.id]);
      await connection.execute('DELETE FROM ball_out_auth_sessions WHERE user_id = ?', [user.id]);
      await connection.commit();
      return res.json({ ok: true, message: 'Your password has been updated. Sign in with your new password.' });
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error('Unable to roll back the password reset transaction.', rollbackError);
        }
      }
      console.error('Unable to reset the database account password.', error);
      return res.status(503).json({ error: 'Unable to reset your password right now. Please try again.' });
    } finally {
      connection?.release();
    }
  });

  app.post('/api/auth/verify-email', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ error: 'Database authentication is not configured.' });
    }
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the email address and six-digit verification code.' });
    }
    try {
      const pool = getMariaDbPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT id, email, role, verification_code_hash, verification_attempts,
                verification_expires_at > UTC_TIMESTAMP() AS code_is_valid
         FROM ball_out_users
         WHERE email = ? AND email_verified_at IS NULL
         LIMIT 1`,
        [normalizedEmail]
      );
      const account = rows[0] as
        | (RowDataPacket & {
            id: string;
            email: string;
            role: string;
            verification_code_hash: string | null;
            verification_attempts: number;
            code_is_valid: number;
          })
        | undefined;
      if (!account || !account.verification_code_hash || Number(account.verification_attempts) >= 5) {
        return res.status(400).json({ error: 'That code is invalid or expired. Request a new one and try again.' });
      }
      const providedHash = Buffer.from(hashAuthValue(code), 'hex');
      const savedHash = account.verification_code_hash
        ? Buffer.from(account.verification_code_hash, 'hex')
        : Buffer.alloc(0);
      if (
        !account.code_is_valid ||
        providedHash.length !== savedHash.length ||
        !timingSafeEqual(providedHash, savedHash)
      ) {
        await pool.execute(
          'UPDATE ball_out_users SET verification_attempts = verification_attempts + 1 WHERE id = ?',
          [account.id]
        );
        return res.status(400).json({ error: 'That code is invalid or expired. Request a new one and try again.' });
      }

      await pool.execute(
        `UPDATE ball_out_users
         SET email_verified_at = UTC_TIMESTAMP(),
             verification_code_hash = NULL,
             verification_expires_at = NULL,
             verification_attempts = 0
         WHERE id = ? AND email_verified_at IS NULL`,
        [account.id]
      );
      const token = await createAuthSession(account.id);
      setSessionCookie(res, token);
      return res.json({
        ok: true,
        token,
        user: {
          id: account.id,
          email: account.email,
          emailVerified: true,
          role: getAccountRole(account.role),
        },
      });
    } catch (error) {
      console.error('Unable to verify the database account email.', error);
      return res.status(503).json({ error: 'Unable to verify your account right now. Please try again.' });
    }
  });

  app.post('/api/auth/sign-in', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ error: 'Database authentication is not configured.' });
    }
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!normalizedEmail || !password || password.length > 128) {
      return res.status(400).json({ error: 'Enter your email and password.' });
    }
    try {
      const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT id, email, password_hash, email_verified_at, role,
                login_failed_attempts,
                login_locked_until > UTC_TIMESTAMP() AS is_locked,
                login_locked_until IS NOT NULL AND login_locked_until <= UTC_TIMESTAMP() AS lock_expired
         FROM ball_out_users WHERE email = ? LIMIT 1`,
        [normalizedEmail]
      );
      const account = rows[0] as
        | (RowDataPacket & {
            id: string;
            email: string;
            password_hash: string;
            email_verified_at: Date | null;
            role: string;
            login_failed_attempts: number;
            is_locked: number;
            lock_expired: number;
          })
        | undefined;
      if (account && Number(account.is_locked)) {
        return res.status(429).json({ error: 'Too many unsuccessful attempts. Try again in 15 minutes.' });
      }
      const passwordMatches = account
        ? await verifyPassword(password, account.password_hash)
        : await verifyPassword(password, 'scrypt:invalid:'.padEnd(143, '0'));
      if (!account || !passwordMatches) {
        if (account) {
          const attempts = Number(account.lock_expired) ? 1 : Number(account.login_failed_attempts) + 1;
          await getMariaDbPool().execute(
            `UPDATE ball_out_users
             SET login_failed_attempts = ?,
                 login_locked_until = IF(? >= 10, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE), NULL)
             WHERE id = ?`,
            [attempts, attempts, account.id]
          );
        }
        return res.status(401).json({ error: 'Email or password is incorrect.' });
      }
      await getMariaDbPool().execute(
        `UPDATE ball_out_users
         SET email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()),
             verification_code_hash = NULL,
             verification_expires_at = NULL,
             verification_attempts = 0,
             login_failed_attempts = 0,
             login_locked_until = NULL
         WHERE id = ?`,
        [account.id]
      );
      if (getAccountRole(account.role) === 'host-admin') {
        const profile = db.hostProfiles.find((entry) => entry.userId === account.id);
        if (profile) profile.lastLoginAt = new Date().toISOString();
        else db.hostProfiles.push({
          userId: account.id,
          status: 'active',
          followUpRequired: false,
          lastLoginAt: new Date().toISOString(),
        });
        saveDatabase(db);
      }
      const token = await createAuthSession(account.id);
      setSessionCookie(res, token);
      return res.json({
        ok: true,
        token,
        user: {
          id: account.id,
          email: account.email,
          emailVerified: true,
          role: getAccountRole(account.role),
        },
      });
    } catch (error) {
      console.error('Unable to sign in to the database account.', error);
      return res.status(503).json({ error: 'Unable to sign in right now. Please try again.' });
    }
  });

  app.get('/api/auth/session', async (req, res) => {
    if (!MARIADB_CONFIGURED) {
      return res.status(503).json({ configured: false, error: 'Database authentication is not configured.' });
    }
    const token = getSessionTokenFromRequest(req, true);
    if (!token) return res.json({ configured: true, user: null });
    try {
      const identity = await findSessionIdentity(token);
      if (!identity) {
        clearSessionCookie(res);
        return res.json({ configured: true, user: null });
      }
      return res.json({
        configured: true,
        token,
        user: {
          id: identity.userId,
          email: identity.email,
          emailVerified: true,
          role: identity.role,
        },
      });
    } catch (error) {
      console.error('Unable to restore the database account session.', error);
      return res.status(503).json({ configured: false, error: 'Unable to load your account right now.' });
    }
  });

  app.post('/api/auth/sign-out', async (req, res) => {
    const token = getSessionTokenFromRequest(req, true);
    try {
      if (MARIADB_CONFIGURED && token) {
        await getMariaDbPool().execute('DELETE FROM ball_out_auth_sessions WHERE token_hash = ?', [hashAuthValue(token)]);
      }
      const adminToken = getAdminSessionToken(req);
      if (MARIADB_CONFIGURED && adminToken) {
        const tokenHash = createHash('sha256').update(adminToken).digest('hex');
        await getMariaDbPool().execute('DELETE FROM ball_out_admin_auth_sessions WHERE token_hash = ?', [tokenHash]);
      }
      clearSessionCookie(res);
      clearAdminSessionCookie(res);
      return res.json({ ok: true });
    } catch (error) {
      console.error('Unable to sign out of the database account.', error);
      return res.status(503).json({ error: 'Unable to sign out right now. Please try again.' });
    }
  });

  app.post('/api/league-manager/sign-in', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const leagueId = String(req.body?.leagueId || '').trim();
    const credential = String(req.body?.credential || '');
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 ||
      !leagueId ||
      credential.length < 8 ||
      credential.length > 128
    ) {
      return res.status(400).json({ error: 'Enter the invited email, league, and manager code or password.' });
    }

    try {
      const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT id, league_id, email, access_code_hash, fallback_password_hash,
                expires_at, revoked_at, failed_attempts, locked_until
         FROM ball_out_league_managers
         WHERE league_id = ? AND email = ?
         LIMIT 1`,
        [leagueId, email]
      );
      const manager = rows[0] as
        | (RowDataPacket & {
            id: string;
            league_id: string;
            email: string;
            access_code_hash: string;
            fallback_password_hash: string | null;
            expires_at: Date | string;
            revoked_at: Date | string | null;
            failed_attempts: number;
            locked_until: Date | string | null;
          })
        | undefined;
      if (!manager || manager.revoked_at || new Date(manager.expires_at).getTime() <= Date.now()) {
        return res.status(401).json({ error: 'The manager code or password is invalid or no longer active.' });
      }
      if (manager.locked_until && new Date(manager.locked_until).getTime() > Date.now()) {
        return res.status(429).json({ error: 'Too many sign-in attempts. Try again after the temporary lock expires.' });
      }
      const league = db.leagues.find((entry) => entry.id === manager.league_id);
      if (!league || league.status === 'COMPLETED') {
        return res.status(403).json({ error: 'Manager access has ended because this season is complete.' });
      }

      const storedCodeHash = Buffer.from(manager.access_code_hash, 'hex');
      const suppliedCodeHash = Buffer.from(hashAuthValue(credential), 'hex');
      const codeMatches =
        /^[a-f0-9]{64}$/i.test(manager.access_code_hash) &&
        storedCodeHash.length === 32 &&
        timingSafeEqual(storedCodeHash, suppliedCodeHash);
      const passwordMatches = manager.fallback_password_hash
        ? await verifyPassword(credential, manager.fallback_password_hash)
        : false;
      if (!codeMatches && !passwordMatches) {
        const failures = Number(manager.failed_attempts || 0) + 1;
        const lockedUntil =
          failures >= 5
            ? new Date(Date.now() + 15 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ')
            : null;
        await getMariaDbPool().execute(
          `UPDATE ball_out_league_managers
           SET failed_attempts = ?, locked_until = ?
           WHERE id = ?`,
          [failures, lockedUntil, manager.id]
        );
        return res.status(failures >= 5 ? 429 : 401).json({
          error: failures >= 5
            ? 'Too many sign-in attempts. Try again in 15 minutes.'
            : 'The manager code or password is invalid or no longer active.',
        });
      }

      const token = randomBytes(32).toString('base64url');
      const sessionExpiresAt = new Date(
        Math.min(Date.now() + 12 * 60 * 60 * 1000, new Date(manager.expires_at).getTime())
      )
        .toISOString()
        .slice(0, 19)
        .replace('T', ' ');
      await getMariaDbPool().execute(
        `INSERT INTO ball_out_league_manager_sessions (token_hash, manager_id, expires_at)
         VALUES (?, ?, ?)`,
        [hashAuthValue(token), manager.id, sessionExpiresAt]
      );
      await getMariaDbPool().execute(
        `UPDATE ball_out_league_managers
         SET failed_attempts = 0, locked_until = NULL
         WHERE id = ?`,
        [manager.id]
      );
      return res.json({
        token,
        manager: { id: manager.id, email: manager.email, leagueId: manager.league_id, expiresAt: manager.expires_at },
        league: { id: league.id, name: league.name },
      });
    } catch (error) {
      console.error(`Unable to sign in league manager ${email}.`, error);
      return res.status(503).json({ error: 'League manager sign-in is unavailable. Please try again.' });
    }
  });

  app.post('/api/league-manager/sign-out', async (req, res) => {
    const token = getSessionTokenFromRequest(req);
    if (token) {
      try {
        await getMariaDbPool().execute(
          'DELETE FROM ball_out_league_manager_sessions WHERE token_hash = ?',
          [hashAuthValue(token)]
        );
      } catch (error) {
        console.error('Unable to end league manager session.', error);
        return res.status(503).json({ error: 'Could not sign out. Please try again.' });
      }
    }
    return res.json({ ok: true });
  });

  const requireSuperAdminSession: express.RequestHandler = async (req, res, next) => {
    const setupRoutes = new Set([
      '/account/password-status',
      '/account/verify-password',
      '/account/change-password',
      '/account/access-status',
      '/account/logout',
    ]);
    if (req.baseUrl === '/api/admin' && setupRoutes.has(req.path)) {
      next();
      return;
    }

    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const requestPath = req.originalUrl.split('?')[0];
      const pathSegments = requestPath.split('/').filter(Boolean);
      res.locals.superAdminAuditEntry = {
        id: randomBytes(16).toString('hex'),
        adminUserId: identity.userId,
        adminEmail: identity.email,
        action: `${req.method} ${requestPath}`,
        target: req.params.userId || req.params.leagueId || req.params.id ||
          (pathSegments[2] === 'hosts' && pathSegments[3] !== 'export.csv'
            ? pathSegments[3]
            : requestPath),
        createdAt: new Date().toISOString(),
      } satisfies SuperAdminAuditEntry;
    }
    next();
  };
  app.use('/api/admin', requireSuperAdminSession);

  app.get('/api/admin/account/access-status', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin' && identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }
    if (!MARIADB_CONFIGURED || !pool) {
      return res.status(503).json({ error: 'Administrator authentication is unavailable.' });
    }
    const token = getAdminSessionToken(req);
    if (!token) return res.json({ authenticated: false });
    try {
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const [sessions] = await pool.execute<RowDataPacket[]>(
        `SELECT user_id FROM ball_out_admin_auth_sessions
         WHERE token_hash = ? AND user_id = ? AND expires_at > UTC_TIMESTAMP()
         LIMIT 1`,
        [tokenHash, identity.userId]
      );
      res.json({ authenticated: sessions.length > 0 });
    } catch (error) {
      console.error('Failed to restore administrator session:', error);
      res.status(503).json({ error: 'Could not restore administrator access.' });
    }
  });

  app.post('/api/admin/account/logout', async (req, res) => {
    try {
      const token = getAdminSessionToken(req);
      if (token && MARIADB_CONFIGURED && pool) {
        const tokenHash = createHash('sha256').update(token).digest('hex');
        await pool.execute('DELETE FROM ball_out_admin_auth_sessions WHERE token_hash = ?', [tokenHash]);
      }
      clearAdminSessionCookie(res);
      res.json({ ok: true });
    } catch (error) {
      console.error('Failed to revoke administrator session:', error);
      return res.status(503).json({ error: 'Could not close administrator access.' });
    }
  });

  app.get('/api/admin/account/password-status', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin' && identity.role !== 'host-admin') {
      if (!SUPER_ADMIN_EMAIL || identity.email !== SUPER_ADMIN_EMAIL) {
        return res.status(403).json({
          error: 'This account is not designated as the platform owner.',
          bootstrapEligible: false,
        });
      }
      const [admins] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT id FROM ball_out_users WHERE role = 'admin' LIMIT 1`
      );
      if (admins.length > 0) {
        return res.status(403).json({
          error: 'A platform owner is already configured. Ask the platform owner to grant this account access.',
          bootstrapEligible: false,
        });
      }
      return res.json({ hasDedicatedPassword: false, bootstrapEligible: true });
    }
    const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
      'SELECT admin_password_hash FROM ball_out_users WHERE id = ? LIMIT 1',
      [identity.userId]
    );
    const account = rows[0] as (RowDataPacket & { admin_password_hash: string | null }) | undefined;
    res.json({
      hasDedicatedPassword: Boolean(account?.admin_password_hash),
      bootstrapEligible: false,
    });
  });

  app.post('/api/admin/account/verify-password', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin' && identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }
    const adminPassword = String(req.body?.adminPassword || '');
    if (!adminPassword || adminPassword.length > 128) {
      return res.status(400).json({ error: 'Enter your dedicated admin password.' });
    }
    const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
      'SELECT admin_password_hash FROM ball_out_users WHERE id = ? LIMIT 1',
      [identity.userId]
    );
    const account = rows[0] as (RowDataPacket & { admin_password_hash: string | null }) | undefined;
    if (!account?.admin_password_hash) {
      return res.status(409).json({ error: 'A dedicated admin password is not configured yet.' });
    }
    if (!(await verifyPassword(adminPassword, account.admin_password_hash))) {
      return res.status(401).json({ error: 'Dedicated admin password is incorrect.' });
    }
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await getMariaDbPool().execute(
      `INSERT INTO ball_out_admin_auth_sessions (token_hash, user_id, expires_at)
       VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR))`,
      [tokenHash, identity.userId]
    );
    setAdminSessionCookie(res, token);
    res.json({ ok: true, verified: true, expiresInSeconds: ADMIN_AUTH_SESSION_DURATION_MS / 1000 });
  });

  app.post('/api/admin/account/change-password', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const isBootstrapCandidate =
      identity.role === 'user' &&
      Boolean(SUPER_ADMIN_EMAIL) &&
      identity.email === SUPER_ADMIN_EMAIL;
    if (identity.role !== 'admin' && identity.role !== 'host-admin' && !isBootstrapCandidate) {
      return res.status(403).json({
        error: 'This account is not designated as the platform owner.',
      });
    }

    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');
    if (!currentPassword || currentPassword.length > 128) {
      return res.status(400).json({ error: 'Enter your current password.' });
    }
    if (newPassword.length < 12 || newPassword.length > 128) {
      return res.status(400).json({ error: 'Use a new password between 12 and 128 characters.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'The new passwords do not match.' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: 'Choose a password different from your current password.' });
    }

    let connection: PoolConnection | undefined;
    let bootstrapLockAcquired = false;
    try {
      connection = await getMariaDbPool().getConnection();
      if (isBootstrapCandidate) {
        const [lockRows] = await connection.query<RowDataPacket[]>(
          `SELECT GET_LOCK('ball_out_super_admin_bootstrap', 10) AS acquired`
        );
        if (Number(lockRows[0]?.acquired) !== 1) {
          throw new Error('Timed out waiting to initialize the platform owner account.');
        }
        bootstrapLockAcquired = true;
      }
      await connection.beginTransaction();
      if (isBootstrapCandidate) {
        const [admins] = await connection.execute<RowDataPacket[]>(
          `SELECT id FROM ball_out_users WHERE role = 'admin' LIMIT 1 FOR UPDATE`
        );
        if (admins.length > 0) {
          await connection.rollback();
          return res.status(409).json({
            error: 'A platform owner is already configured. Ask the platform owner to grant this account access.',
          });
        }
      }
      const [rows] = await connection.execute<RowDataPacket[]>(
        'SELECT password_hash, admin_password_hash, role FROM ball_out_users WHERE id = ? LIMIT 1 FOR UPDATE',
        [identity.userId]
      );
      const account = rows[0] as (RowDataPacket & {
        password_hash: string;
        admin_password_hash: string | null;
        role: string;
      }) | undefined;
      if (
        isBootstrapCandidate &&
        (!account || account.role !== 'user' || identity.email !== SUPER_ADMIN_EMAIL)
      ) {
        await connection.rollback();
        return res.status(403).json({ error: 'This account is not eligible to initialize the platform owner.' });
      }
      const currentCredentialHash = account?.admin_password_hash || account?.password_hash;
      if (!currentCredentialHash || !(await verifyPassword(currentPassword, currentCredentialHash))) {
        await connection.rollback();
        return res.status(400).json({
          error: account?.admin_password_hash
            ? 'Your current dedicated admin password is incorrect.'
            : 'Your current account password is incorrect.',
        });
      }
      if (account?.admin_password_hash && await verifyPassword(newPassword, account.password_hash)) {
        await connection.rollback();
        return res.status(400).json({ error: 'Choose a dedicated admin password different from your account password.' });
      }

      const passwordHash = await hashPassword(newPassword);
      await connection.execute(
        `UPDATE ball_out_users
         SET admin_password_hash = ?, role = CASE WHEN ? = 1 THEN 'admin' ELSE role END
         WHERE id = ?`,
        [passwordHash, isBootstrapCandidate ? 1 : 0, identity.userId]
      );
      await connection.execute(
        'DELETE FROM ball_out_admin_auth_sessions WHERE user_id = ?',
        [identity.userId]
      );
      await connection.commit();
      return res.json({
        ok: true,
        bootstrapCompleted: isBootstrapCandidate,
        message: isBootstrapCandidate
          ? 'Platform owner account initialized. Reloading to apply your admin access.'
          : 'Your dedicated admin password has been updated.',
      });
    } catch (error) {
      if (connection) {
        await connection.rollback().catch((rollbackError: unknown) =>
          console.error('Unable to roll back administrator password change.', rollbackError)
        );
      }
      console.error(`Unable to change administrator password for ${identity.userId}.`, error);
      return res.status(503).json({ error: 'Unable to change your password right now. Please try again.' });
    } finally {
      if (connection && bootstrapLockAcquired) {
        await connection
          .query(`SELECT RELEASE_LOCK('ball_out_super_admin_bootstrap')`)
          .catch((error: unknown) =>
            console.error('Unable to release the platform owner bootstrap lock.', error)
          );
      }
      connection?.release();
    }
  });

  app.post('/api/admin/accounts/grant-access', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only a verified administrator can grant admin access.' });
    }

    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const dateOfBirth = String(req.body?.dateOfBirth || '');
    const password = String(req.body?.password || '');
    if (!name || name.length > 100) {
      return res.status(400).json({ error: 'Enter a name between 1 and 100 characters.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Use an admin password between 8 and 128 characters.' });
    }
    if (email === identity.email) {
      return res.status(400).json({ error: 'Use the password-change form to update your own admin password.' });
    }

    let connection: PoolConnection | undefined;
    try {
      connection = await getMariaDbPool().getConnection();
      await connection.beginTransaction();
      const passwordHash = await hashPassword(password);
      const [rows] = await connection.execute<RowDataPacket[]>(
        'SELECT id FROM ball_out_users WHERE email = ? LIMIT 1',
        [email]
      );
      const existingUser = rows[0] as (RowDataPacket & { id: string }) | undefined;
      let userId: string;
      if (existingUser) {
        userId = existingUser.id;
        await connection.execute(
          `UPDATE ball_out_users
           SET admin_password_hash = NULL, email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()),
               role = 'admin', login_failed_attempts = 0, login_locked_until = NULL
           WHERE id = ?`,
          [userId]
        );
      } else {
        userId = randomBytes(16).toString('hex');
        await connection.execute(
          `INSERT INTO ball_out_users
            (id, email, password_hash, admin_password_hash, email_verified_at, role)
           VALUES (?, ?, ?, NULL, UTC_TIMESTAMP(), 'admin')`,
          [userId, email, passwordHash]
        );
      }
      await connection.execute('DELETE FROM ball_out_auth_sessions WHERE user_id = ?', [userId]);
      await connection.execute('DELETE FROM ball_out_admin_auth_sessions WHERE user_id = ?', [userId]);
      await connection.execute('DELETE FROM ball_out_password_resets WHERE user_id = ?', [userId]);
      await connection.commit();
      return res.status(existingUser ? 200 : 201).json({
        ok: true,
        message: existingUser
          ? `Admin access and a new password were set for ${email}.`
          : `Admin account created for ${email}.`,
        user: { id: userId, name, email, role: 'admin' },
      });
    } catch (error) {
      if (connection) {
        await connection.rollback().catch((rollbackError: unknown) =>
          console.error('Unable to roll back administrator access provisioning.', rollbackError)
        );
      }
      console.error(`Unable to grant administrator access to ${email}.`, error);
      return res.status(503).json({ error: 'Unable to grant admin access right now. Please try again.' });
    } finally {
      connection?.release();
    }
  });

  if (MARIADB_CONFIGURED) {
    app.use('/api', async (req, res, next) => {
      let client: PoolConnection | undefined;
      let transactionOpen = false;
      let released = false;
      let capacityBaselines = new Map<string, ReturnType<typeof hostCapacityUsage>>();
      const finishTransaction = async (commit: boolean) => {
        if (!client || released) return;
        try {
          if (transactionOpen) {
            if (commit && mariaDbWritePending) {
              await persistMariaDbState(client, db);
            }
            await (commit ? client.commit() : client.rollback());
            transactionOpen = false;
          }
        } catch (error) {
          released = true;
          client.destroy();
          throw error;
        }
        released = true;
        client.release();
      };

      try {
        client = await getMariaDbPool().getConnection();
        await client.beginTransaction();
        transactionOpen = true;
        const [rows] = await client.query<StateRow[]>(
          `SELECT payload FROM ${MARIADB_TABLE} WHERE id = 1 FOR UPDATE`
        );
        if (!rows[0]?.payload) throw new Error('MariaDB league state is missing.');
        db = normalizeLeagueDatabase(JSON.parse(rows[0].payload) as LeagueDatabase);
        mariaDbWritePending = false;

        const identity = await optionalIdentity(req);
        const visibleLeagueIds = await visibleLeagueIdsForRequest(req, identity);
        if (isPlatformOwnerRoute(req) && identity?.role !== 'admin') {
          await finishTransaction(false);
          return res.status(identity ? 403 : 401).json({
            error: identity
              ? 'Only the platform owner (Super Admin) can perform this action.'
              : 'Sign in with the Super Admin account to continue.',
          });
        }
        if (
          isOwnerOrHostOnlyRoute(req) &&
          identity?.role !== 'admin' &&
          identity?.role !== 'host-admin'
        ) {
          await finishTransaction(false);
          return res.status(identity ? 403 : 401).json({
            error: identity
              ? 'This account cannot manage competitions.'
              : 'Sign in with an organizer account to continue.',
          });
        }

        const path = apiRequestPath(req);
        const isHostingCheckout = path === '/api/hosting/checkout' && req.method === 'POST';
        const isHostingStatus = path === '/api/hosting/status' && req.method === 'GET';
        const isLeagueLinkCheckout =
          path === '/api/hosting/league-links/checkout' && req.method === 'POST';
        const isHostSetup = isHostSetupRoute(req);
        if (
          (isHostingCheckout || isHostingStatus || isLeagueLinkCheckout) &&
          identity?.role !== 'host-admin'
        ) {
          await finishTransaction(false);
          return res.status(identity ? 403 : 401).json({
            error: 'Sign in with an organizer account to manage hosting access.',
          });
        }

        if (identity?.role === 'host-admin') {
          if (
            isHostingCheckout ||
            isHostingStatus ||
            isLeagueLinkCheckout ||
            isHostSetup ||
            path === '/api/state' ||
            path === '/api/private-leagues/invite-access'
          ) {
            if (isHostingCheckout && !db.hostingPlans.some((plan) => plan.active)) {
              await finishTransaction(false);
              return res.status(503).json({ error: 'No organizer plans are currently available.' });
            }
          } else {
            const targetLeagueIds = requestLeagueIds(req);
            const isCreatingLeague = path === '/api/leagues' && req.method === 'POST';
            const entitled = hasActiveHostingEntitlement(identity.userId);
            const isScheduleOnly = hasScheduleOnlyAccess(identity.userId);
            const linkOnlyLeagueId =
              /^\/api\/leagues\/([^/]+)$/.exec(path)?.[1] ||
              /^\/api\/hosting\/league-links\/([^/]+)\/schedule$/.exec(path)?.[1];
            if (
              isCreatingLeague &&
              !db.hostProfiles.some(
                (profile) => profile.userId === identity.userId && profile.setupCompletedAt
              )
            ) {
              await finishTransaction(false);
              return res.status(409).json({ error: 'Complete your one-time host setup before creating an event.' });
            }
            if (!entitled && isScheduleOnly) {
              const ownedLinkLeagues = db.leagues.filter(
                (league) => league.ownerUserId === identity.userId
              );
              const hasBoundLinkSubscription = linkOnlyLeagueId
                ? hasActiveLeagueLinkSubscription(identity.userId, linkOnlyLeagueId)
                : false;
              const linkOnlyActionAllowed =
                (isCreatingLeague &&
                  ownedLinkLeagues.length === 0 &&
                  hasActiveLeagueLinkSubscription(identity.userId) &&
                  db.leagueLinkSubscriptions?.some(
                    (subscription) =>
                      subscription.userId === identity.userId &&
                      !subscription.leagueId &&
                      subscription.status === 'active' &&
                      (!subscription.currentPeriodEnd ||
                        Date.parse(subscription.currentPeriodEnd) > Date.now())
                  )) ||
                (req.method === 'PATCH' &&
                  /^\/api\/leagues\/[^/]+$/.test(path) &&
                  hasBoundLinkSubscription &&
                  db.leagues.some(
                    (league) =>
                      league.id === linkOnlyLeagueId &&
                      league.ownerUserId === identity.userId
                  )) ||
                (req.method === 'PUT' &&
                  /^\/api\/hosting\/league-links\/[^/]+\/schedule$/.test(path) &&
                  hasBoundLinkSubscription &&
                  db.leagues.some(
                    (league) =>
                      league.id === linkOnlyLeagueId &&
                      league.ownerUserId === identity.userId
                  ));
              if (!linkOnlyActionAllowed) {
                await finishTransaction(false);
                return res.status(403).json({
                  error: 'Link Your League access is limited to one league page and its schedule.',
                });
              }
            } else if (!entitled) {
              await finishTransaction(false);
              return res.status(402).json({ error: 'Choose and pay for a hosting plan before managing competitions.' });
            }
            if (!isScheduleOnly) {
              if (
                isCreatingLeague ||
                (targetLeagueIds.size > 0 &&
                  Array.from(targetLeagueIds).every((leagueId) =>
                    db.leagues.some((league) => league.id === leagueId && league.ownerUserId === identity.userId)
                  ))
              ) {
                if (!isCreatingLeague && targetLeagueIds.size === 0) {
                  await finishTransaction(false);
                  return res.status(403).json({ error: 'A competition must be selected for this action.' });
                }
              } else {
                await finishTransaction(false);
                return res.status(403).json({ error: 'Organizer access is limited to competitions assigned to your account.' });
              }
            }
          }
        }


        if (
          identity?.role !== 'admin' &&
          !isPrivateAccessRequest(req) &&
          !isPublicRosterApplication(req) &&
          !isOpenNetworkSubApplication(req) &&
          !isAuthorizedSubMatchdayPass(req, identity) &&
          Array.from(requestLeagueIds(req)).some((leagueId) => !visibleLeagueIds.has(leagueId))
        ) {
          await finishTransaction(false);
          return res.status(404).json({ error: 'Competition not found or invite access is required.' });
        }

        if (identity?.role !== 'admin') {
          const capacityOwners = new Set<string>();
          for (const leagueId of requestLeagueIds(req)) {
            const ownerUserId = db.leagues.find((league) => league.id === leagueId)?.ownerUserId;
            if (ownerUserId) capacityOwners.add(ownerUserId);
          }
          if (identity?.role === 'host-admin') capacityOwners.add(identity.userId);
          capacityBaselines = new Map(
            Array.from(capacityOwners, (userId) => [userId, hostCapacityUsage(userId)])
          );
        }

        const sendJson = res.json.bind(res);
        let responseStarted = false;
        res.once('finish', () => {
          void finishTransaction(false).catch((error: unknown) =>
            console.error('Failed to close the MariaDB request transaction.', error)
          );
        });
        res.once('close', () => {
          if (!res.writableEnded) {
            void finishTransaction(false).catch((error: unknown) =>
              console.error('Failed to roll back the disconnected MariaDB request.', error)
            );
          }
        });
        res.json = (body: unknown) => {
          if (responseStarted) return res;
          responseStarted = true;
          void (async () => {
            if (res.statusCode < 400) {
              for (const [userId, before] of capacityBaselines) {
                const after = hostCapacityUsage(userId);
                const addition = {
                  events: Math.max(0, after.events - before.events),
                  teams: Math.max(0, after.teams - before.teams),
                  players: Math.max(0, after.players - before.players),
                };
                const capacityError = hostCapacityErrorForAddition(userId, addition, before);
                if (capacityError) {
                  await finishTransaction(false);
                  mariaDbWritePending = false;
                  res.status(409);
                  sendJson({ error: capacityError });
                  return;
                }
              }
            }
            if (
              identity?.role === 'host-admin' &&
              res.statusCode < 400 &&
              !['GET', 'HEAD'].includes(req.method) &&
              isOwnerOrHostOnlyRoute(req)
            ) {
              const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
              if (profile) {
                profile.lastActivityAt = new Date().toISOString();
                saveDatabase(db);
              }
            }
            const responseLeagueIds = await visibleLeagueIdsForRequest(req, identity);
            const scopeValue = (value: unknown): unknown => {
              if (!value || typeof value !== 'object') return value;
              if ('leagues' in value && Array.isArray((value as LeagueDatabase).leagues)) {
                return scopeLeagueDatabase(value as LeagueDatabase, responseLeagueIds, identity);
              }
              if ('db' in value) {
                const record = value as Record<string, unknown>;
                return { ...record, db: scopeValue(record.db) };
              }
              if ('state' in value) {
                const record = value as Record<string, unknown>;
                return { ...record, state: scopeValue(record.state) };
              }
              return value;
            };
            const auditEntry = res.locals.superAdminAuditEntry as SuperAdminAuditEntry | undefined;
            if (auditEntry && res.statusCode >= 200 && res.statusCode < 300) {
              db.superAdminAuditLog = [...(db.superAdminAuditLog || []), auditEntry].slice(-5000);
              saveDatabase(db);
            }
            const scopedBody = scopeValue(body);
            await finishTransaction(true);
            mariaDbWritePending = false;
            sendJson(scopedBody);
          })().catch(async (error: unknown) => {
            console.error('Failed to persist league state to MariaDB.', error);
            mariaDbWritePending = false;
            try {
              await finishTransaction(false);
            } catch (rollbackError) {
              console.error('Failed to roll back the MariaDB request transaction.', rollbackError);
            }
            if (!res.headersSent) {
              res.status(500);
              sendJson({ error: 'Unable to save league data. Please try again.' });
            }
          });
          return res;
        };
        next();
      } catch (error) {
        mariaDbWritePending = false;
        console.error('Unable to connect to the MariaDB league database.', error);
        try {
          await finishTransaction(false);
        } catch (rollbackError) {
          console.error('Failed to roll back the MariaDB request transaction.', rollbackError);
        }
        res.status(503).json({ error: 'League database is unavailable.' });
      }
    });
  }

  app.patch('/api/admin/leagues/:id/moderation', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'Event not found.' });
    if (req.body?.featured !== undefined && typeof req.body.featured !== 'boolean') {
      return res.status(400).json({ error: 'Choose whether the event should be featured.' });
    }
    if (req.body?.unpublished !== undefined && typeof req.body.unpublished !== 'boolean') {
      return res.status(400).json({ error: 'Choose whether the event should be unpublished.' });
    }
    if (
      req.body?.featured === true &&
      (league.visibility === 'private' || league.unpublishedAt || league.status === 'DRAFT')
    ) {
      return res.status(409).json({ error: 'Only published public events can be featured.' });
    }
    if (req.body?.featured !== undefined) league.featured = req.body.featured;
    if (req.body?.unpublished === true) {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (!reason || reason.length > 500) {
        return res.status(400).json({ error: 'Add a moderation reason of 1 to 500 characters.' });
      }
      league.unpublishedAt = new Date().toISOString();
      league.unpublishedReason = reason;
    } else if (req.body?.unpublished === false) {
      delete league.unpublishedAt;
      delete league.unpublishedReason;
    }
    saveDatabase(db);
    res.json({ league, db });
  });

  app.get('/api/admin/leagues/:id/managers', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can manage league manager access.' });
    }
    if (!db.leagues.some((league) => league.id === req.params.id)) {
      return res.status(404).json({ error: 'League not found.' });
    }
    try {
      const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT id, league_id AS leagueId, email, expires_at AS expiresAt,
                revoked_at AS revokedAt, created_at AS createdAt
         FROM ball_out_league_managers
         WHERE league_id = ?
         ORDER BY created_at DESC`,
        [req.params.id]
      );
      return res.json({ managers: rows });
    } catch (error) {
      console.error(`Unable to load league managers for league ${req.params.id}.`, error);
      return res.status(503).json({ error: 'Could not load league manager access.' });
    }
  });

  app.post('/api/admin/leagues/:id/managers', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can add league managers.' });
    }
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    if (league.status === 'COMPLETED') {
      return res.status(409).json({ error: 'A completed season cannot receive new managers.' });
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Enter a valid manager email address.' });
    }

    const accessCode = randomBytes(9).toString('base64url');
    const accessCodeHash = hashAuthValue(accessCode);
    const expiresAt = managerAccessExpiresAt(league)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
    const managerId = randomBytes(16).toString('hex');
    try {
      await getMariaDbPool().execute(
        `INSERT INTO ball_out_league_managers
           (id, league_id, email, access_code_hash, fallback_password_hash, expires_at, revoked_at,
            failed_attempts, locked_until, created_by)
         VALUES (?, ?, ?, ?, NULL, ?, NULL, 0, NULL, ?)
         ON DUPLICATE KEY UPDATE
           access_code_hash = VALUES(access_code_hash),
           fallback_password_hash = NULL,
           expires_at = VALUES(expires_at),
           revoked_at = NULL,
           failed_attempts = 0,
           locked_until = NULL,
           created_by = VALUES(created_by)`,
        [managerId, league.id, email, accessCodeHash, expiresAt, identity.userId]
      );
      const [managerRows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT id FROM ball_out_league_managers WHERE league_id = ? AND email = ? LIMIT 1`,
        [league.id, email]
      );
      const savedManager = managerRows[0] as (RowDataPacket & { id: string }) | undefined;
      if (!savedManager) throw new Error('League manager record was not saved.');
      await getMariaDbPool().execute(
        `DELETE FROM ball_out_league_manager_sessions WHERE manager_id = ?`,
        [savedManager.id]
      );

      try {
        await sendAppEmail({
          to: email,
          subject: `League manager access for ${league.name}`,
          html: `<p>You have been invited to manage <strong>${escapeHtml(league.name)}</strong> on Ball Out Soccer.</p><p>Your league manager code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${escapeHtml(accessCode)}</p><p>Sign in at <a href="${appBaseUrl()}/league-manager?leagueId=${encodeURIComponent(league.id)}">${appBaseUrl()}/league-manager</a>. Keep this code private. Your access ends when the season ends or on ${new Date(expiresAt.replace(' ', 'T') + 'Z').toLocaleDateString()}.</p>`,
        });
      } catch (emailError) {
        await getMariaDbPool().execute(
          `UPDATE ball_out_league_managers SET revoked_at = UTC_TIMESTAMP() WHERE id = ?`,
          [savedManager.id]
        );
        throw emailError;
      }

      return res.status(201).json({
        manager: { id: savedManager.id, leagueId: league.id, email, expiresAt },
        message: `Manager code emailed to ${email}.`,
      });
    } catch (error) {
      console.error(`Unable to provision league manager for ${email} in ${league.id}.`, error);
      return res.status(502).json({
        error: error instanceof Error && error.message.includes('SMTP')
          ? error.message
          : 'Could not create or email league manager access. Check email delivery and try again.',
      });
    }
  });

  app.post('/api/admin/leagues/:leagueId/managers/:managerId/recovery-password', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can create a manager recovery password.' });
    }
    const customPassword = String(req.body?.password || '');
    if (customPassword.length < 12 || customPassword.length > 128) {
      return res.status(400).json({ error: 'Set a custom password between 12 and 128 characters.' });
    }
    try {
      const passwordHash = await hashPassword(customPassword);
      const [result] = await getMariaDbPool().execute(
        `UPDATE ball_out_league_managers
         SET fallback_password_hash = ?, failed_attempts = 0, locked_until = NULL
         WHERE id = ? AND league_id = ? AND revoked_at IS NULL
           AND expires_at > UTC_TIMESTAMP()`,
        [passwordHash, req.params.managerId, req.params.leagueId]
      );
      if (!('affectedRows' in result) || Number(result.affectedRows) === 0) {
        return res.status(404).json({ error: 'Active league manager not found.' });
      }
      await getMariaDbPool().execute(
        `DELETE FROM ball_out_league_manager_sessions WHERE manager_id = ?`,
        [req.params.managerId]
      );
      return res.json({
        message: 'Custom manager password saved. Share it securely with the manager.',
      });
    } catch (error) {
      console.error(`Unable to create recovery password for manager ${req.params.managerId}.`, error);
      return res.status(503).json({ error: 'Could not create a manager recovery password.' });
    }
  });

  app.delete('/api/admin/leagues/:leagueId/managers/:managerId', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can revoke league manager access.' });
    }
    try {
      const [result] = await getMariaDbPool().execute(
        `UPDATE ball_out_league_managers
         SET revoked_at = UTC_TIMESTAMP()
         WHERE id = ? AND league_id = ? AND revoked_at IS NULL`,
        [req.params.managerId, req.params.leagueId]
      );
      if (!('affectedRows' in result) || Number(result.affectedRows) === 0) {
        return res.status(404).json({ error: 'Active league manager not found.' });
      }
      await getMariaDbPool().execute(
        `DELETE FROM ball_out_league_manager_sessions WHERE manager_id = ?`,
        [req.params.managerId]
      );
      return res.json({ ok: true });
    } catch (error) {
      console.error(`Unable to revoke league manager ${req.params.managerId}.`, error);
      return res.status(503).json({ error: 'Could not revoke manager access.' });
    }
  });

  app.get('/api/league-manager/:leagueId/state', async (req, res) => {
    const manager = await verifiedLeagueManager(req, res, req.params.leagueId);
    if (!manager) return;
    const league = db.leagues.find((entry) => entry.id === manager.leagueId);
    if (!league) return res.status(404).json({ error: 'Managed league not found.' });
    const teams = db.teams.filter((team) => team.leagueId === league.id);
    return res.json({
      manager: { email: manager.email, leagueId: league.id },
      league,
      teams,
      players: db.players.filter((player) => player.leagueId === league.id),
      matches: db.matches.filter((match) => match.leagueId === league.id),
    });
  });

  app.post('/api/league-manager/:leagueId/rosters', async (req, res) => {
    const manager = await verifiedLeagueManager(req, res, req.params.leagueId);
    if (!manager) return;
    const league = db.leagues.find((entry) => entry.id === manager.leagueId);
    const team = db.teams.find(
      (entry) => entry.id === req.body?.teamId && entry.leagueId === manager.leagueId
    );
    if (!league || !team) return res.status(404).json({ error: 'Choose a team in your assigned league.' });
    if (team.registrationUnavailable) {
      return res.status(409).json({ error: 'Roster changes are disabled for a cancelled team registration.' });
    }
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const dateOfBirth = String(req.body?.dateOfBirth || '');
    const gender = req.body?.gender === 'Female' ? 'Female' : 'Male';
    const positionValue = String(req.body?.position || '');
    const position = (['GK', 'DEF', 'MID', 'FWD'] as const).find(
      (candidate) => candidate === positionValue
    );
    if (
      !name ||
      name.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 ||
      !isEligibleAdultBirthDate(dateOfBirth) ||
      !position
    ) {
      return res.status(400).json({ error: 'Enter a valid name, email, date of birth (18+), gender, and position.' });
    }
    if (
      db.players.some(
        (player) =>
          player.leagueId === league.id &&
          !player.registrationCancelledAt &&
          !db.teams.find((entry) => entry.id === player.teamId)?.registrationUnavailable &&
          player.email.trim().toLowerCase() === email
      )
    ) {
      return res.status(409).json({ error: 'This email is already registered in this season.' });
    }
    const roster = db.players.filter((player) => player.teamId === team.id);
    const evaluation = evaluateTeamRosterAddition(team, league, teamRosterWithReservations(team.id), gender);
    if (!evaluation.allowed) return res.status(409).json({ error: evaluation.reason });
    const now = new Date().toISOString();
    const player: Player = {
      id: uid('pl'),
      name,
      email,
      dateOfBirth,
      teamId: team.id,
      leagueId: league.id,
      position,
      gender,
      jerseyNumber: Math.max(0, ...roster.map((entry) => entry.jerseyNumber || 0)) + 1,
      isFreeAgent: false,
      skillRating: league.skillLevel,
      isCaptain: !team.captainId,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: now,
      lastMarketActionAt: now,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: false,
      registrationPaidAmount: 0,
      registrationStatus: 'Pending Payment',
    };
    if (!team.captainId) {
      team.captainId = player.id;
      team.captainName = player.name;
    }
    if (evaluation.shouldAutoFlipTo4M7F) {
      team.customMaleCap = 4;
      team.customFemaleCap = 7;
      team.autoFlippedCoEd = true;
    }
    db.players.push(player);
    markTeamRosterChanged(team, now);
    setTeamConfirmation(team, league);
    saveDatabase(db);
    return res.status(201).json({
      players: db.players.filter((entry) => entry.leagueId === league.id),
      teams: db.teams.filter((entry) => entry.leagueId === league.id),
      player,
    });
  });

  app.post('/api/league-manager/:leagueId/rosters/import', async (req, res) => {
    const manager = await verifiedLeagueManager(req, res, req.params.leagueId);
    if (!manager) return;
    const league = db.leagues.find((entry) => entry.id === manager.leagueId);
    const team = db.teams.find(
      (entry) => entry.id === req.body?.teamId && entry.leagueId === manager.leagueId
    );
    const rows = req.body?.players;
    if (!league || !team) return res.status(404).json({ error: 'Choose a team in your assigned league.' });
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
      return res.status(400).json({ error: 'Import between 1 and 100 player rows at a time.' });
    }

    const seenEmails = new Set<string>();
    const normalizedRows: Array<{
      name: string;
      email: string;
      dateOfBirth: string;
      gender: 'Male' | 'Female';
      position: Player['position'];
    }> = [];
    for (const row of rows) {
      const name = String(row?.name || '').trim();
      const email = String(row?.email || '').trim().toLowerCase();
      const dateOfBirth = String(row?.dateOfBirth || '');
      const gender = row?.gender === 'Female' ? 'Female' : row?.gender === 'Male' ? 'Male' : null;
      const position = (['GK', 'DEF', 'MID', 'FWD'] as const).find(
        (candidate) => candidate === row?.position
      );
      if (
        !name ||
        name.length > 100 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 ||
        !isEligibleAdultBirthDate(dateOfBirth) ||
        !gender ||
        !position
      ) {
        return res.status(400).json({
          error: 'Every row needs a player name, valid email, dateOfBirth for an adult (18+), gender (Male or Female), and position (GK, DEF, MID, or FWD).',
        });
      }
      if (seenEmails.has(email) || db.players.some(
        (player) =>
          player.leagueId === league.id &&
          !player.registrationCancelledAt &&
          !db.teams.find((entry) => entry.id === player.teamId)?.registrationUnavailable &&
          player.email.trim().toLowerCase() === email
      )) {
        return res.status(409).json({ error: `The email ${email} is already registered in this season or import.` });
      }
      seenEmails.add(email);
      normalizedRows.push({ name, email, dateOfBirth, gender, position });
    }

    const simulatedTeam = { ...team };
    const simulatedRoster: Array<Pick<Player, 'gender'>> = [...teamRosterWithReservations(team.id)];
    for (const row of normalizedRows) {
      const evaluation = evaluateTeamRosterAddition(simulatedTeam, league, simulatedRoster, row.gender);
      if (!evaluation.allowed) return res.status(409).json({ error: `${row.name}: ${evaluation.reason}` });
      simulatedRoster.push({ gender: row.gender });
      if (evaluation.shouldAutoFlipTo4M7F) {
        simulatedTeam.customMaleCap = 4;
        simulatedTeam.customFemaleCap = 7;
        simulatedTeam.autoFlippedCoEd = true;
      }
    }
    if (league.ownerUserId) {
      const capacityError = hostCapacityErrorForAddition(league.ownerUserId, {
        events: 0,
        teams: 0,
        players: normalizedRows.length,
      });
      if (capacityError) return res.status(409).json({ error: capacityError });
    }

    const now = new Date().toISOString();
    const currentRoster = db.players.filter((player) => player.teamId === team.id);
    const importedPlayers: Player[] = normalizedRows.map((row, index) => ({
      id: uid('pl'),
      name: row.name,
      email: row.email,
      dateOfBirth: row.dateOfBirth,
      teamId: team.id,
      leagueId: league.id,
      position: row.position,
      gender: row.gender,
      jerseyNumber: Math.max(0, ...currentRoster.map((entry) => entry.jerseyNumber || 0)) + index + 1,
      isFreeAgent: false,
      skillRating: league.skillLevel,
      isCaptain: !team.captainId && index === 0,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: now,
      lastMarketActionAt: now,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: false,
      registrationPaidAmount: 0,
      registrationStatus: 'Pending Payment',
    }));
    Object.assign(team, {
      customMaleCap: simulatedTeam.customMaleCap,
      customFemaleCap: simulatedTeam.customFemaleCap,
      autoFlippedCoEd: simulatedTeam.autoFlippedCoEd,
    });
    if (!team.captainId && importedPlayers[0]) {
      team.captainId = importedPlayers[0].id;
      team.captainName = importedPlayers[0].name;
    }
    db.players.push(...importedPlayers);
    markTeamRosterChanged(team, now);
    setTeamConfirmation(team, league);
    saveDatabase(db);
    return res.status(201).json({
      players: db.players.filter((entry) => entry.leagueId === league.id),
      teams: db.teams.filter((entry) => entry.leagueId === league.id),
      importedCount: importedPlayers.length,
    });
  });

  app.post('/api/webhooks/stripe', async (req, res) => {
    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
      return res.status(503).json({ error: 'Stripe webhook verification is not configured.' });
    }
    const signature = req.header('stripe-signature');
    if (!signature || !Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: 'Invalid Stripe webhook request.' });
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body, signature, process.env.STRIPE_WEBHOOK_SECRET);
    } catch (error) {
      console.error('Rejected Stripe webhook with an invalid signature.', error);
      return res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
    }

    db.stripeProcessedEventIds = db.stripeProcessedEventIds || [];
    if (db.stripeProcessedEventIds.includes(event.id)) {
      return res.json({ received: true, duplicate: true });
    }

    try {
      if (
        event.type === 'checkout.session.completed' ||
        event.type === 'checkout.session.async_payment_succeeded'
      ) {
        const session = event.data.object as Stripe.Checkout.Session;
        const metadata = session.metadata || {};
        if (metadata.purpose === 'hosting_subscription') {
          const hostingSubscription = db.hostingSubscriptions.find(
            (entry) =>
              entry.userId === metadata.userId &&
              entry.planId === metadata.planId &&
              entry.billingCycle === metadata.billingCycle &&
              entry.stripeCheckoutSessionId === session.id
          );
          if (!hostingSubscription) {
            throw new Error('Organizer checkout does not match a recorded purchase.');
          }
          if (hostingSubscription.status !== 'cancelled' && hostingSubscription.status !== 'active') {
            await activateHostingCheckout(stripe, session, hostingSubscription);
          }
        }
        if (metadata.purpose === 'league_link_subscription') {
          const linkSubscription = db.leagueLinkSubscriptions?.find(
            (entry) =>
              entry.userId === metadata.userId &&
              entry.leagueId === metadata.leagueId &&
              entry.stripeCheckoutSessionId === session.id
          );
          if (!linkSubscription) {
            throw new Error('League link checkout does not match a recorded purchase.');
          }
          const stripeSubscriptionId =
            typeof session.subscription === 'string'
              ? session.subscription
              : session.subscription?.id;
          if (!stripeSubscriptionId) {
            throw new Error('League link checkout is missing its Stripe subscription.');
          }
          const stripeSubscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);
          linkSubscription.stripeSubscriptionId = stripeSubscription.id;
          linkSubscription.stripeCustomerId =
            typeof stripeSubscription.customer === 'string'
              ? stripeSubscription.customer
              : stripeSubscription.customer.id;
          linkSubscription.status =
            stripeSubscription.status === 'active' || stripeSubscription.status === 'trialing'
              ? 'active'
              : stripeSubscription.status === 'past_due'
                ? 'past_due'
                : 'pending';
          const periodEnd = stripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((left, right) => left - right)[0];
          if (periodEnd) linkSubscription.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
        }
        if (metadata.purpose === 'hosting_feature_subscription') {
          const featureSubscription = db.hostingFeatureSubscriptions?.find(
            (entry) =>
              entry.userId === metadata.userId &&
              entry.leagueId === metadata.leagueId &&
              entry.featureId === metadata.featureId &&
              entry.stripeCheckoutSessionId === session.id
          );
          if (!featureSubscription) {
            throw new Error('League perk checkout does not match a recorded purchase.');
          }
          const stripeSubscriptionId =
            typeof session.subscription === 'string'
              ? session.subscription
              : session.subscription?.id;
          if (!stripeSubscriptionId) {
            throw new Error('League perk checkout is missing its Stripe subscription.');
          }
          const stripeSubscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);
          featureSubscription.stripeSubscriptionId = stripeSubscription.id;
          featureSubscription.stripeCustomerId =
            typeof stripeSubscription.customer === 'string'
              ? stripeSubscription.customer
              : stripeSubscription.customer.id;
          featureSubscription.status =
            stripeSubscription.status === 'active' || stripeSubscription.status === 'trialing'
              ? 'active'
              : stripeSubscription.status === 'past_due' || stripeSubscription.status === 'unpaid'
                ? 'past_due'
                : 'pending';
          const periodEnd = stripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((left, right) => left - right)[0];
          if (periodEnd) featureSubscription.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
        }
        if (metadata.purpose === 'platform_fee_addon') {
          const addonSubscription = db.platformFeeAddonSubscriptions?.find(
            (entry) =>
              entry.userId === metadata.userId &&
              entry.stripeCheckoutSessionId === session.id
          );
          if (!addonSubscription) {
            throw new Error('No-percentage-fee add-on checkout does not match a recorded purchase.');
          }
          const stripeSubscriptionId =
            typeof session.subscription === 'string'
              ? session.subscription
              : session.subscription?.id;
          if (!stripeSubscriptionId) throw new Error('No-percentage-fee add-on checkout has no subscription.');
          const stripeSubscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);
          addonSubscription.stripeSubscriptionId = stripeSubscription.id;
          addonSubscription.status =
            stripeSubscription.status === 'active' || stripeSubscription.status === 'trialing'
              ? 'active'
              : stripeSubscription.status === 'past_due' || stripeSubscription.status === 'unpaid'
                ? 'past_due'
                : stripeSubscription.status === 'canceled' || stripeSubscription.status === 'incomplete_expired'
                  ? 'cancelled'
                  : 'pending';
          const periodEnd = stripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((left, right) => left - right)[0];
          if (periodEnd) addonSubscription.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
          addonSubscription.cancelAtPeriodEnd = stripeSubscription.cancel_at_period_end;
        }
        if (metadata.purpose === 'captain_payment_method' && session.mode === 'setup') {
          const team = db.teams.find((entry) => entry.id === metadata.teamId);
          const setupIntentId =
            typeof session.setup_intent === 'string' ? session.setup_intent : session.setup_intent?.id;
          const sessionCustomerId =
            typeof session.customer === 'string' ? session.customer : session.customer?.id;
          if (
            !team ||
            !setupIntentId ||
            team.captainAccountId !== metadata.captainAccountId ||
            team.stripeCustomerId !== sessionCustomerId
          ) {
            throw new Error('Stripe setup session is missing its team or setup intent.');
          }
          const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
          const paymentMethodId =
            typeof setupIntent.payment_method === 'string'
              ? setupIntent.payment_method
              : setupIntent.payment_method?.id;
          if (!paymentMethodId) throw new Error('Stripe setup intent has no saved payment method.');
          team.stripePaymentMethodId = paymentMethodId;
        }

        if (
          metadata.purpose === 'team_captain_registration_payment' &&
          session.mode === 'payment' &&
          session.payment_status === 'paid'
        ) {
          const team = db.teams.find((entry) => entry.id === metadata.teamId);
          const captain = db.players.find(
            (entry) => entry.id === metadata.captainId && entry.teamId === team?.id
          );
          const league = db.leagues.find((entry) => entry.id === team?.leagueId);
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const paidAmount = (session.amount_total || 0) / 100;
          if (!team || !captain || !league || !paymentIntentId || paidAmount <= 0) {
            throw new Error('Captain registration payment is missing its team, league, player, or payment details.');
          }
          const expectedAmount =
            team.paymentMode === 'full'
              ? team.totalFee
              : Math.min(
                  team.totalFee,
                  Math.round((team.totalFee / Math.max(1, team.splitTargetPlayers)) * 100) / 100
                );
          const paidEmail = session.customer_details?.email?.trim().toLowerCase();
          if (pendingPaidCapacityClaims.has(team.id)) {
            return res.status(409).json({ error: 'Registration payment is already being processed.' });
          }
          const capacityAvailable =
            teamCapacityCount(league.id, team.id) < Math.max(0, league.maxTeams);
          const validPayment =
            team.captainRegistrationSessionId === session.id &&
            team.captainAccountId === metadata.captainAccountId &&
            captain.email.trim().toLowerCase() === paidEmail &&
            captain.registrationStatus !== 'Complete' &&
            capacityAvailable &&
            Math.round(paidAmount * 100) === Math.round(expectedAmount * 100);
          if (!validPayment) {
            await refundRegistrationPayment(
              paymentIntentId,
              `refund-invalid-captain-registration-${session.id}`
            );
            if (!capacityAvailable) team.registrationUnavailable = true;
          } else {
            pendingPaidCapacityClaims.set(team.id, league.id);
            try {
              const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
              const paymentMethodId =
                typeof intent.payment_method === 'string'
                  ? intent.payment_method
                  : intent.payment_method?.id;
              const nowIso = new Date().toISOString();
              captain.registrationPaidAmount = paidAmount;
              captain.registrationStatus = 'Complete';
              captain.registrationCompletedAt = nowIso;
              captain.registrationPaymentIntentId = paymentIntentId;
              team.amountPaid = Math.min(team.totalFee, team.amountPaid + paidAmount);
              team.captainPaymentIntentId = paymentIntentId;
              team.stripePaymentMethodId = paymentMethodId || team.stripePaymentMethodId;
              if (team.amountPaid >= team.totalFee) {
                team.registrationStatus = 'Complete';
                team.registrationCompletedAt = team.registrationCompletedAt || nowIso;
              }
              setTeamConfirmation(team, league);
            } finally {
              pendingPaidCapacityClaims.delete(team.id);
            }
          }
        }

        if (
          metadata.purpose === 'team_balance_checkout' &&
          session.mode === 'payment' &&
          session.payment_status === 'paid'
        ) {
          const team = db.teams.find((entry) => entry.id === metadata.teamId);
          const league = db.leagues.find((entry) => entry.id === metadata.leagueId);
          const captain = db.players.find((entry) => entry.id === metadata.captainId);
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const sessionCustomerId =
            typeof session.customer === 'string' ? session.customer : session.customer?.id;
          const paidAmount = (session.amount_total || 0) / 100;
          if (!team || !league || !captain || !paymentIntentId || paidAmount <= 0) {
            throw new Error('Team balance payment is missing its team, league, captain, or payment details.');
          }
          const alreadyProcessed =
            team.balanceCheckoutSessionId === session.id &&
            team.balanceCheckoutPaymentIntentId === paymentIntentId;
          const paidEmail = session.customer_details?.email?.trim().toLowerCase();
          const outstandingBalance = Math.round((team.totalFee - team.amountPaid) * 100);
          const validPayment =
            alreadyProcessed ||
            (team.balanceCheckoutSessionId === session.id &&
              team.balanceCheckoutAmountCents === Math.round(paidAmount * 100) &&
              team.captainAccountId === metadata.captainAccountId &&
              team.captainId === metadata.captainId &&
              captain.teamId === team.id &&
              captain.email.trim().toLowerCase() === paidEmail &&
              team.stripeCustomerId === sessionCustomerId &&
              outstandingBalance === Math.round(paidAmount * 100));
          if (!validPayment) {
            await refundRegistrationPayment(
              paymentIntentId,
              `refund-invalid-team-balance-${session.id}`
            );
          } else if (!alreadyProcessed) {
            team.amountPaid = Math.min(team.totalFee, team.amountPaid + paidAmount);
            team.balanceCheckoutPaymentIntentId = paymentIntentId;
            team.seasonFeeSettled = team.amountPaid >= team.totalFee;
            team.registrationStatus = team.seasonFeeSettled ? 'Complete' : 'Pending Payment';
            if (team.seasonFeeSettled) {
              team.registrationCompletedAt = team.registrationCompletedAt || new Date().toISOString();
            }
            setTeamConfirmation(team, league);
          }
        }

        if (
          metadata.purpose === 'solo_registration_payment' &&
          session.mode === 'payment' &&
          session.payment_status === 'paid'
        ) {
          const player = db.players.find((entry) => entry.id === metadata.playerId);
          const team = db.teams.find((entry) => entry.id === metadata.teamId);
          const league = db.leagues.find((entry) => entry.id === metadata.leagueId);
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const paidAmount = (session.amount_total || 0) / 100;
          if (!player || !team || !league || player.teamId !== team.id || !paymentIntentId || paidAmount <= 0) {
            throw new Error('Free-agent payment is missing its player, team, league, or payment details.');
          }
          const paidEmail = session.customer_details?.email?.trim().toLowerCase();
          const validPayment =
            player.registrationCheckoutSessionId === session.id &&
            player.isFreeAgent === true &&
            player.email.trim().toLowerCase() === paidEmail &&
            player.email.trim().toLowerCase() === metadata.accountEmail?.trim().toLowerCase() &&
            player.registrationStatus !== 'Complete' &&
            Math.round(paidAmount * 100) ===
              Math.round(
                Math.max(
                  0,
                  player.onCallPartner ? league.entryFeeSolo / 2 : league.entryFeeSolo
                ) * 100
              );
          if (!validPayment) {
            await refundRegistrationPayment(
              paymentIntentId,
              `refund-invalid-solo-registration-${session.id}`
            );
          } else {
            const nowIso = new Date().toISOString();
            player.registrationPaidAmount = paidAmount;
            if (player.onCallPartner) {
              player.onCallPartner.primarySharePaid = paidAmount;
              player.onCallPartner.primaryPaymentStatus = 'Paid';
              if (player.onCallPartner.partnerSharePaid && player.onCallPartner.partnerSharePaid > 0) {
                player.registrationStatus = 'Complete';
                player.registrationCompletedAt = nowIso;
              }
            } else {
              player.registrationStatus = 'Complete';
              player.registrationCompletedAt = nowIso;
            }
            player.registrationPaymentIntentId = paymentIntentId;
            team.amountPaid = Math.min(team.totalFee, team.amountPaid + paidAmount);
            if (team.amountPaid >= team.totalFee) {
              team.registrationStatus = 'Complete';
              team.registrationCompletedAt = team.registrationCompletedAt || nowIso;
            }
            setTeamConfirmation(team, league);
            const deal = db.doneDeals.find(
              (entry) =>
                entry.kind === 'free_agent' &&
                entry.leagueId === league.id &&
                entry.summary === `${player.name} placed onto ${team.name}`
            );
            if (deal) {
              deal.details = player.onCallPartner
                ? `On-Call Partner (${player.position} · ${player.gender || 'Male'}) · Primary $${paidAmount} paid — partner share pending`
                : `Free Agent (${player.position} · ${player.gender || 'Male'}) · $${paidAmount} paid — Complete`;
            }
          }
        }

        if (
          metadata.purpose === 'on_call_partner_payment' &&
          session.mode === 'payment' &&
          session.payment_status === 'paid'
        ) {
          const player = db.players.find((entry) => entry.id === metadata.playerId);
          const team = db.teams.find((entry) => entry.id === metadata.teamId);
          const league = db.leagues.find((entry) => entry.id === metadata.leagueId);
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const paidAmount = (session.amount_total || 0) / 100;
          const partner = player?.onCallPartner;
          const paidEmail = session.customer_details?.email?.trim().toLowerCase();
          if (
            !player ||
            !team ||
            !league ||
            !partner ||
            player.teamId !== team.id ||
            !paymentIntentId ||
            paidAmount <= 0
          ) {
            throw new Error('On-call partner payment is missing its player, team, league, or payment details.');
          }
          const validPayment =
            partner.partnerCheckoutSessionId === session.id &&
            partner.partnerEmail.trim().toLowerCase() === paidEmail &&
            partner.partnerEmail.trim().toLowerCase() === metadata.partnerEmail?.trim().toLowerCase() &&
            partner.partnerPaymentStatus !== 'Paid' &&
            Math.round(paidAmount * 100) ===
              Math.round(Math.max(0, league.entryFeeSolo / 2) * 100);
          if (!validPayment) {
            await refundRegistrationPayment(
              paymentIntentId,
              `refund-invalid-on-call-partner-${session.id}`
            );
          } else {
            const nowIso = new Date().toISOString();
            partner.partnerSharePaid = paidAmount;
            partner.partnerPaymentStatus = 'Paid';
            partner.partnerPaymentIntentId = paymentIntentId;
            player.registrationPaidAmount =
              (partner.primarySharePaid || 0) + paidAmount;
            if (
              partner.primaryPaymentStatus === 'Paid' &&
              partner.partnerPaymentStatus === 'Paid'
            ) {
              player.registrationStatus = 'Complete';
              player.registrationCompletedAt = nowIso;
            }
            team.amountPaid = Math.min(team.totalFee, team.amountPaid + paidAmount);
            if (team.amountPaid >= team.totalFee) {
              team.registrationStatus = 'Complete';
              team.registrationCompletedAt = team.registrationCompletedAt || nowIso;
            }
            setTeamConfirmation(team, league);
          }
        }

        if (
          metadata.purpose === 'standby_registration_payment' &&
          session.mode === 'payment' &&
          session.payment_status === 'paid'
        ) {
          const team = db.teams.find((entry) => entry.id === metadata.teamId);
          const league = db.leagues.find((entry) => entry.id === metadata.leagueId);
          const standby = team?.standbyWaitlist?.find((entry) => entry.id === metadata.standbyEntryId);
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const paidAmount = (session.amount_total || 0) / 100;
          if (!team || !league || !standby || !paymentIntentId || paidAmount <= 0) {
            throw new Error('Standby payment is missing its team, league, entry, or payment details.');
          }
          const paidEmail = session.customer_details?.email?.trim().toLowerCase();
          const alreadyVerified =
            standby.paymentVerified === true &&
            standby.registrationCheckoutSessionId === session.id &&
            standby.registrationPaymentIntentId === paymentIntentId;
          const validPayment =
            alreadyVerified ||
            (standby.registrationCheckoutSessionId === session.id &&
              standby.paymentVerified !== true &&
              standby.email.trim().toLowerCase() === paidEmail &&
              standby.email.trim().toLowerCase() === metadata.accountEmail?.trim().toLowerCase() &&
              Math.round(paidAmount * 100) === Math.round(Math.max(0, league.entryFeeSolo) * 100));
          if (!validPayment) {
            await refundRegistrationPayment(
              paymentIntentId,
              `refund-invalid-standby-registration-${session.id}`
            );
          } else {
            standby.registrationPaidAmount = paidAmount;
            standby.registrationPaymentIntentId = paymentIntentId;
            standby.paymentVerified = true;
            standby.paidAt = standby.paidAt || new Date().toISOString();
          }
        }

        if (
          metadata.purpose === 'free_agent_friend_payment' &&
          session.mode === 'payment' &&
          session.payment_status === 'paid'
        ) {
          const invite = db.freeAgentInvites.find((entry) => entry.id === metadata.inviteId);
          const inviter = db.players.find((entry) => entry.id === invite?.inviterPlayerId);
          const league = db.leagues.find((entry) => entry.id === invite?.leagueId);
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const paidAmount = (session.amount_total || 0) / 100;
          if (!invite || !inviter || !league || !paymentIntentId || paidAmount <= 0) {
            throw new Error('Friend registration payment is missing its invite, player, league, or payment details.');
          }
          const alreadyAccepted =
            invite.status === 'Accepted' &&
            invite.checkoutSessionId === session.id &&
            invite.paymentIntentId === paymentIntentId;
          const paidEmail = session.customer_details?.email?.trim().toLowerCase();
          const validPayment =
            alreadyAccepted ||
            (invite.status === 'Pending' &&
              invite.checkoutSessionId === session.id &&
              inviter.id === metadata.inviterPlayerId &&
              inviter.email.trim().toLowerCase() === paidEmail &&
              inviter.registrationStatus === 'Complete' &&
              (inviter.registrationPaidAmount ?? 0) >= invite.selfFee &&
              Math.round(paidAmount * 100) === Math.round(Math.max(0, invite.friendFee) * 100));
          if (!validPayment) {
            await refundRegistrationPayment(
              paymentIntentId,
              `refund-invalid-free-agent-friend-${session.id}`
            );
          } else if (!alreadyAccepted) {
            try {
              acceptFreeAgentFriendInvite(invite, paymentIntentId);
            } catch (error) {
              await refundRegistrationPayment(
                paymentIntentId,
                `refund-unavailable-free-agent-friend-${session.id}`
              );
              invite.checkoutSessionId = undefined;
              console.error('Unable to complete paid free-agent friend registration.', error);
            }
          }
        }

        if (
          metadata.purpose === 'roster_invite_payment' &&
          session.mode === 'payment' &&
          session.payment_status === 'paid'
        ) {
          const invite = db.teamInvites.find((entry) => entry.id === metadata.teamInviteId);
          const team = db.teams.find((entry) => entry.id === metadata.teamId);
          const league = db.leagues.find((entry) => entry.id === invite?.leagueId);
          if (!invite || !team || !league || invite.teamId !== team.id) {
            throw new Error('Paid roster invite refers to a missing team, league, or invitation.');
          }
          const opening = rosterOpeningForInvite(invite);
          const pendingOpeningInvites = db.teamInvites.filter(
            (entry) =>
              entry.id !== invite.id &&
              entry.rosterOpeningId === opening?.id &&
              (entry.source === 'open-roster' || entry.source === 'open-roster-application') &&
              (entry.status === 'Pending' || entry.status === 'Payment Pending')
          ).length;
          const openingHasSpace =
            invite.source !== 'open-roster' ||
            Boolean(
              opening &&
                opening.status === 'Open' &&
                (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) +
                  pendingOpeningInvites <
                  Math.max(1, opening.playersNeeded ?? 1) &&
                remainingTeamGames(team.id, league.id) >= 4
            );
          const paidEmail = session.customer_details?.email?.toLowerCase();
          if (invite.status !== 'Accepted') {
            const evaluation = evaluateTeamRosterAddition(
              team,
              league,
              teamRosterWithReservations(
                team.id,
                invite.id,
                invite.source === 'open-roster' ? invite.rosterOpeningId : undefined
              ),
              invite.invitedGender
            );
            const paymentIntentId =
              typeof session.payment_intent === 'string'
                ? session.payment_intent
                : session.payment_intent?.id;
            const paidAmount = (session.amount_total || 0) / 100;
            if (!paymentIntentId || paidAmount <= 0) {
              throw new Error('Paid roster invite is missing its payment details.');
            }

            if (invite.checkoutSessionId !== session.id) {
              await refundRegistrationPayment(
                paymentIntentId,
                `refund-stale-roster-checkout-${session.id}`
              );
            } else if (paidEmail !== invite.invitedEmail?.toLowerCase()) {
              await refundRegistrationPayment(paymentIntentId, `refund-email-mismatch-${invite.id}`);
              invite.status = 'Declined';
              invite.paymentIntentId = paymentIntentId;
            } else if (
              !evaluation.allowed ||
              db.players.some(
                (player) =>
                  player.leagueId === invite.leagueId &&
                  player.email.trim().toLowerCase() === invite.invitedEmail?.trim().toLowerCase()
              ) ||
              !openingHasSpace ||
              !isEligibleAdultBirthDate(invite.invitedDateOfBirth) ||
              !invite.waiverSignedAt ||
              !invite.waiverSignatureName?.trim()
            ) {
              await refundRegistrationPayment(paymentIntentId, `refund-invalid-roster-invite-${invite.id}`);
              invite.status = 'Declined';
              invite.paymentIntentId = paymentIntentId;
            } else {
              const captainRefund = team.seasonFeeSettled
                ? Math.min(invite.feeDue || paidAmount, paidAmount)
                : 0;
              if (captainRefund > 0 && team.captainPaymentIntentId) {
                await refundRegistrationPayment(
                  team.captainPaymentIntentId,
                  `refund-captain-for-invite-${invite.id}`,
                  Math.round(captainRefund * 100)
                );
              }
              const nowIso = new Date().toISOString();
              if (evaluation.shouldAutoFlipTo4M7F) {
                team.customMaleCap = 4;
                team.customFemaleCap = 7;
                team.autoFlippedCoEd = true;
              }
              const player = registrationInvitePlayer(invite, team, league, nowIso);
              db.players.push(player);
              if (opening) releaseReplacedPlayer(opening, team, nowIso);
              closeRosterOpeningSlotForInvite(invite, player.id);
              if (team.seasonFeeSettled) {
                if (captainRefund > 0 && team.captainPaymentIntentId) {
                  team.captainRefundedAmount = (team.captainRefundedAmount || 0) + captainRefund;
                } else {
                  team.leagueCreditBalance = (team.leagueCreditBalance || 0) + paidAmount;
                }
              } else {
                team.amountPaid = Math.min(team.totalFee, team.amountPaid + paidAmount);
                team.registrationStatus =
                  team.amountPaid >= team.totalFee ? 'Complete' : 'Pending Payment';
                if (team.registrationStatus === 'Complete') team.registrationCompletedAt = nowIso;
              }
              invite.status = 'Accepted';
              invite.paymentIntentId = paymentIntentId;
              markTeamRosterChanged(team, nowIso);
              setTeamConfirmation(team, league);
            }
          }
        }
      } else if (event.type === 'checkout.session.async_payment_failed') {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.purpose === 'hosting_subscription') {
          const pending = db.hostingSubscriptions.find(
            (entry) =>
              entry.stripeCheckoutSessionId === session.id &&
              entry.status === 'pending'
          );
          if (pending) {
            pending.status = 'cancelled';
            pending.expiresAt = new Date().toISOString();
          }
        }
        if (session.metadata?.purpose === 'league_link_subscription') {
          const pending = db.leagueLinkSubscriptions?.find(
            (entry) =>
              entry.stripeCheckoutSessionId === session.id &&
              entry.status === 'pending'
          );
          if (pending) pending.status = 'cancelled';
        }
        if (session.metadata?.purpose === 'hosting_feature_subscription') {
          const pending = db.hostingFeatureSubscriptions?.find(
            (entry) =>
              entry.stripeCheckoutSessionId === session.id &&
              entry.status === 'pending'
          );
          if (pending) pending.status = 'cancelled';
        }
        if (session.metadata?.purpose === 'platform_fee_addon') {
          const pending = db.platformFeeAddonSubscriptions?.find(
            (entry) =>
              entry.stripeCheckoutSessionId === session.id &&
              entry.status === 'pending'
          );
          if (pending) pending.status = 'cancelled';
        }
      } else if (event.type.startsWith('customer.subscription.')) {
        const stripeSubscription = event.data.object as Stripe.Subscription;
        const hostingSubscription = db.hostingSubscriptions.find(
          (entry) => entry.stripeSubscriptionId === stripeSubscription.id
        );
        if (hostingSubscription) {
          hostingSubscription.status =
            stripeSubscription.status === 'active' || stripeSubscription.status === 'trialing'
              ? 'active'
              : stripeSubscription.status === 'canceled'
                ? 'cancelled'
                : stripeSubscription.status === 'past_due' || stripeSubscription.status === 'unpaid'
                  ? 'past_due'
                  : hostingSubscription.status;
          const metadataPlanId = stripeSubscription.metadata.planId;
          if (db.hostingPlans.some((plan) => plan.id === metadataPlanId)) {
            hostingSubscription.planId = metadataPlanId as HostingPlan['id'];
          }
          const billingTermMonths = Number(stripeSubscription.metadata.billingTermMonths);
          if (billingTermMonths === 4 || billingTermMonths === 8 || billingTermMonths === 12) {
            hostingSubscription.billingTermMonths = billingTermMonths;
          }
          const periodEnd = stripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((a, b) => a - b)[0];
          hostingSubscription.currentPeriodEnd =
            periodEnd
              ? new Date(periodEnd * 1000).toISOString()
              : hostingSubscription.currentPeriodEnd;
          hostingSubscription.expiresAt = hostingSubscription.currentPeriodEnd;
          hostingSubscription.cancelAtPeriodEnd = stripeSubscription.cancel_at_period_end;
          if (
            hostingSubscription.scheduledPlanId &&
            hostingSubscription.planId === hostingSubscription.scheduledPlanId
          ) {
            hostingSubscription.scheduledPlanId = undefined;
            hostingSubscription.scheduledPlanAt = undefined;
            hostingSubscription.stripeSubscriptionScheduleId = undefined;
          }
        }
        const leagueLinkSubscription = db.leagueLinkSubscriptions?.find(
          (entry) => entry.stripeSubscriptionId === stripeSubscription.id
        );
        if (leagueLinkSubscription) {
          leagueLinkSubscription.status =
            stripeSubscription.status === 'active' || stripeSubscription.status === 'trialing'
              ? 'active'
              : stripeSubscription.status === 'canceled'
                ? 'cancelled'
                : stripeSubscription.status === 'past_due' || stripeSubscription.status === 'unpaid'
                  ? 'past_due'
                  : leagueLinkSubscription.status;
          const periodEnd = stripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((left, right) => left - right)[0];
          if (periodEnd) {
            leagueLinkSubscription.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
          }
        }
        const featureSubscription = db.hostingFeatureSubscriptions?.find(
          (entry) => entry.stripeSubscriptionId === stripeSubscription.id
        );
        if (featureSubscription) {
          featureSubscription.status =
            stripeSubscription.status === 'active' || stripeSubscription.status === 'trialing'
              ? 'active'
              : stripeSubscription.status === 'canceled' || stripeSubscription.status === 'incomplete_expired'
                ? 'cancelled'
                : stripeSubscription.status === 'past_due' || stripeSubscription.status === 'unpaid'
                  ? 'past_due'
                  : featureSubscription.status;
          const periodEnd = stripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((left, right) => left - right)[0];
          if (periodEnd) {
            featureSubscription.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
          }
        }
        const platformFeeAddon = db.platformFeeAddonSubscriptions?.find(
          (entry) => entry.stripeSubscriptionId === stripeSubscription.id
        );
        if (platformFeeAddon) {
          platformFeeAddon.status =
            stripeSubscription.status === 'active' || stripeSubscription.status === 'trialing'
              ? 'active'
              : stripeSubscription.status === 'canceled'
                ? 'cancelled'
                : stripeSubscription.status === 'past_due' || stripeSubscription.status === 'unpaid'
                  ? 'past_due'
                  : platformFeeAddon.status;
          const periodEnd = stripeSubscription.items.data
            .map((item) => item.current_period_end)
            .filter((timestamp) => timestamp > 0)
            .sort((left, right) => left - right)[0];
          if (periodEnd) platformFeeAddon.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
          platformFeeAddon.cancelAtPeriodEnd = stripeSubscription.cancel_at_period_end;
        }
      } else if (event.type === 'account.updated') {
        const account = event.data.object as Stripe.Account;
        const profile = db.hostProfiles.find((entry) => entry.stripeAccountId === account.id);
        if (profile) {
          profile.stripeAccountChargesEnabled = account.charges_enabled;
          profile.stripeAccountPayoutsEnabled = account.payouts_enabled;
        }
      } else if (event.type === 'account.application.deauthorized') {
        const connectedAccountId = event.account;
        const profile = connectedAccountId
          ? db.hostProfiles.find((entry) => entry.stripeAccountId === connectedAccountId)
          : undefined;
        if (profile) {
          profile.stripeAccountId = undefined;
          profile.stripeAccountChargesEnabled = false;
          profile.stripeAccountPayoutsEnabled = false;
          profile.stripeAccountConnectedAt = undefined;
        }
      }

      db.stripeProcessedEventIds.push(event.id);
      saveDatabase(db);
      return res.json({ received: true });
    } catch (error) {
      console.error(`Unable to process Stripe event ${event.id}.`, error);
      return res.status(500).json({ error: 'Stripe event processing failed; it can be retried.' });
    }
  });

  app.get('/api/registration-invites', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    res.json(
      db.teamInvites.filter(
        (invite) =>
          (invite.source === 'program-registration' || invite.source === 'open-roster') &&
          invite.invitedEmail?.toLowerCase() === identity.email &&
          (invite.status === 'Pending' || invite.status === 'Payment Pending')
      )
    );
  });

  const accountPlayerContext = (identity: AuthIdentity) => {
    const email = identity.email.trim().toLowerCase();
    const memberships = db.players.filter(
      (player) =>
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
        (player.email.trim().toLowerCase() === email ||
          player.onCallPartner?.partnerEmail.trim().toLowerCase() === email)
    );
    const eligibleTeamIds = new Set([
      ...memberships.map((player) => player.teamId).filter(Boolean),
      ...db.teams
        .filter(
          (team) =>
            team.captainAccountId === identity.userId &&
            !team.registrationUnavailable
        )
        .map((team) => team.id),
    ]);
    const eligibleTeams = db.teams.filter(
      (team) => eligibleTeamIds.has(team.id) && !team.registrationUnavailable
    );
    const eligibleLeagueIds = new Set([
      ...memberships.map((player) => player.leagueId),
      ...eligibleTeams.map((team) => team.leagueId),
    ]);
    return { eligibleTeamIds, eligibleTeams, eligibleLeagueIds };
  };

  app.post('/api/account/enable-hosting', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role === 'admin') {
      return res.status(409).json({ error: 'Platform administrator accounts cannot be converted to host accounts.' });
    }
    if (db.hostProfiles.some((profile) => profile.userId === identity.userId && profile.deactivatedAt)) {
      return res.status(403).json({ error: 'Host access was deactivated by the platform owner. Contact platform support to request reinstatement.' });
    }
    if (identity.role === 'host-admin') {
      return res.json({ ok: true, role: 'host-admin' });
    }
    try {
      const pool = getMariaDbPool();
      const [updateResult] = await pool.execute<ResultSetHeader>(
        `UPDATE ball_out_users
         SET role = 'host-admin'
         WHERE id = ? AND role = 'user' AND email_verified_at IS NOT NULL`,
        [identity.userId]
      );
      if (updateResult.affectedRows === 0) {
        const [accounts] = await pool.execute<RowDataPacket[]>(
          'SELECT role FROM ball_out_users WHERE id = ? AND email_verified_at IS NOT NULL LIMIT 1',
          [identity.userId]
        );
        if (accounts[0]?.role !== 'host-admin') {
          return res.status(409).json({ error: 'This account could not be enabled for hosting. Please sign in again and retry.' });
        }
      }
      return res.json({ ok: true, role: 'host-admin' });
    } catch (error) {
      console.error(`Unable to enable hosting for account ${identity.userId}.`, error);
      return res.status(503).json({ error: 'Could not enable hosting for your account right now. Please try again.' });
    }
  });

  app.get('/api/account/player-context', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    try {
      const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT active_league_id, active_team_id
         FROM ball_out_player_contexts
         WHERE user_id = ?
         LIMIT 1`,
        [identity.userId]
      );
      const stored = rows[0] as
        | (RowDataPacket & { active_league_id: string | null; active_team_id: string | null })
        | undefined;
      const context = accountPlayerContext(identity);
      const activeLeagueId =
        stored?.active_league_id &&
        context.eligibleLeagueIds.has(stored.active_league_id)
          ? stored.active_league_id
          : null;
      const storedTeam = stored?.active_team_id
        ? context.eligibleTeams.find(
            (team) =>
              team.id === stored.active_team_id &&
              team.leagueId === activeLeagueId
          )
        : undefined;
      return res.json({
        activeLeagueId,
        activeTeamId: storedTeam?.id || null,
      });
    } catch (error) {
      console.error(`Unable to load active player context for account ${identity.userId}.`, error);
      return res.status(503).json({ error: 'Could not load your active league and team right now.' });
    }
  });

  app.put('/api/account/player-context', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const body = req.body as Record<string, unknown> | null;
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).some(
        (field) => field !== 'activeLeagueId' && field !== 'activeTeamId'
      ) ||
      typeof body.activeLeagueId !== 'string' ||
      !body.activeLeagueId.trim() ||
      body.activeLeagueId.length > 80 ||
      (body.activeTeamId !== null &&
        body.activeTeamId !== undefined &&
        (typeof body.activeTeamId !== 'string' || body.activeTeamId.length > 80))
    ) {
      return res.status(400).json({ error: 'Choose a valid active league and team.' });
    }
    const activeLeagueId = body.activeLeagueId.trim();
    const activeTeamId =
      typeof body.activeTeamId === 'string' && body.activeTeamId.trim()
        ? body.activeTeamId.trim()
        : null;
    const context = accountPlayerContext(identity);
    const activeTeam = activeTeamId
      ? context.eligibleTeams.find(
          (team) =>
            team.id === activeTeamId &&
            team.leagueId === activeLeagueId &&
            context.eligibleTeamIds.has(team.id)
        )
      : undefined;
    if (
      !context.eligibleLeagueIds.has(activeLeagueId) ||
      (activeTeamId && !activeTeam)
    ) {
      return res.status(403).json({
        error: 'You can only save a league and team where your account has an active membership.',
      });
    }

    try {
      await getMariaDbPool().execute(
        `INSERT INTO ball_out_player_contexts (user_id, active_league_id, active_team_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           active_league_id = VALUES(active_league_id),
           active_team_id = VALUES(active_team_id),
           updated_at = CURRENT_TIMESTAMP`,
        [identity.userId, activeLeagueId, activeTeamId]
      );
      return res.json({ activeLeagueId, activeTeamId });
    } catch (error) {
      console.error(`Unable to save active player context for account ${identity.userId}.`, error);
      return res.status(503).json({ error: 'Could not save your active league and team right now.' });
    }
  });

  app.patch('/api/account/players/:id', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'A valid player profile update is required.' });
    }

    const updates = req.body as Record<string, unknown>;
    const allowedFields = new Set(['name', 'position', 'availableToSub']);
    if (
      Object.keys(updates).length === 0 ||
      Object.keys(updates).some((field) => !allowedFields.has(field))
    ) {
      return res.status(400).json({ error: 'Only player name, position, and substitute availability can be updated.' });
    }

    const player = db.players.find(
      (entry) =>
        entry.id === req.params.id &&
        entry.email.trim().toLowerCase() === identity.email
    );
    if (!player) return res.status(404).json({ error: 'Player profile not found for this account.' });

    if ('name' in updates) {
      if (typeof updates.name !== 'string' || !updates.name.trim() || updates.name.trim().length > 80) {
        return res.status(400).json({ error: 'Player name must be between 1 and 80 characters.' });
      }
      player.name = updates.name.trim();
    }
    if ('position' in updates) {
      if (!['GK', 'DEF', 'MID', 'FWD'].includes(String(updates.position))) {
        return res.status(400).json({ error: 'Select a valid player position.' });
      }
      player.position = updates.position as Player['position'];
    }
    if ('availableToSub' in updates) {
      if (typeof updates.availableToSub !== 'boolean') {
        return res.status(400).json({ error: 'Substitute availability must be true or false.' });
      }
      player.availableToSub = updates.availableToSub;
    }

    saveDatabase(db);
    return res.json({ player });
  });

  app.post('/api/teams/:id/roster-openings/:openingId/invites', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (!requireStripe(res)) return;
    if (!isSmtpConfigured()) {
      return res.status(503).json({ error: 'Invitation email delivery is not configured. Set the SMTP environment variables.' });
    }

    const team = db.teams.find((entry) => entry.id === req.params.id);
    const opening = (db.rosterOpenings || []).find(
      (entry) => entry.id === req.params.openingId && entry.teamId === req.params.id
    );
    const league = db.leagues.find((entry) => entry.id === team?.leagueId);
    if (!team || !opening || !league) return res.status(404).json({ error: 'Team, league, or roster request not found.' });
    if (team.captainAccountId !== identity.userId || !team.stripeCustomerId) {
      return res.status(403).json({ error: 'Only this team’s verified captain can invite players to its paid roster.' });
    }
    if (team.amountPaid < team.totalFee) {
      return res.status(409).json({ error: 'Settle the team fee before inviting replacement players.' });
    }
    if (opening.status !== 'Open' || remainingTeamGames(team.id, league.id) < 4) {
      return res.status(409).json({ error: 'This roster request is no longer available; at least 4 scheduled games must remain.' });
    }

    const { invitedName, invitedEmail, invitedGender, position } = req.body as {
      invitedName: string;
      invitedEmail: string;
      invitedGender?: 'Male' | 'Female';
      position?: Player['position'];
    };
    const normalizedEmail = invitedEmail?.trim().toLowerCase();
    if (!invitedName?.trim() || !normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter the invited player’s name and a valid email address.' });
    }
    if (normalizedEmail === identity.email) {
      return res.status(400).json({ error: 'You cannot invite your own email address.' });
    }
    if (invitedGender !== opening.gender) {
      return res.status(400).json({ error: `This roster request is for ${opening.gender} players.` });
    }
    if (db.players.some((player) => player.email.trim().toLowerCase() === normalizedEmail)) {
      return res.status(409).json({ error: 'This email already belongs to a registered player.' });
    }
    if (
      db.teamInvites.some(
        (invite) =>
          invite.invitedEmail?.trim().toLowerCase() === normalizedEmail &&
          (invite.status === 'Pending' || invite.status === 'Payment Pending')
      )
    ) {
      return res.status(409).json({ error: 'This email already has a pending team invitation.' });
    }

    const pendingOpeningInvites = db.teamInvites.filter(
      (invite) =>
        (invite.source === 'open-roster' || invite.source === 'open-roster-application') &&
        invite.rosterOpeningId === opening.id &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
    ).length;
    const availableInvites =
      Math.max(1, opening.playersNeeded ?? 1) -
      (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) -
      pendingOpeningInvites;
    if (availableInvites < 1) {
      return res.status(409).json({ error: 'All requested roster spots already have an invitation or a joined player.' });
    }

    const simulatedRoster = teamRosterWithReservations(team.id, undefined, opening.id);
    const evaluation = evaluateTeamRosterAddition(team, league, simulatedRoster, invitedGender || opening.gender);
    if (!evaluation.allowed) {
      return res.status(409).json({ error: evaluation.reason || 'The team roster has reached its player limit.' });
    }

    const invite: TeamInvite = {
      id: uid('inv'),
      teamId: team.id,
      teamName: team.name,
      leagueId: league.id,
      leagueName: league.name,
      invitedName: invitedName.trim(),
      invitedEmail: normalizedEmail,
      invitedGender: opening.gender,
      position: (['GK', 'DEF', 'MID', 'FWD'].includes(position || '') ? position : opening.position) as Player['position'],
      isPaidInFullFreeJoin: opening.fee === 0,
      status: 'Pending',
      createdAt: new Date().toISOString(),
      source: 'open-roster',
      rosterOpeningId: opening.id,
      feeDue: opening.fee,
    };
    db.teamInvites.unshift(invite);
    saveDatabase(db);

    try {
      const inviteUrl = `${appBaseUrl()}/programs?invite=${encodeURIComponent(invite.id)}`;
      await sendAppEmail({
        to: normalizedEmail,
        subject: `Open roster invitation from ${team.name}`,
        html: `<p>Hi ${escapeHtml(invite.invitedName)},</p><p>${escapeHtml(team.captainName)} invited you to fill an open roster spot with ${escapeHtml(team.name)} in ${escapeHtml(league.name)}.</p><p>Your roster invite fee is $${invite.feeDue?.toFixed(2)}. Sign in with this email to review and accept:</p><p><a href="${inviteUrl}">Review team invitation</a></p>`,
      });
      invite.emailSentAt = new Date().toISOString();
      saveDatabase(db);
      res.json({ db, invite });
    } catch (error) {
      invite.status = 'Declined';
      saveDatabase(db);
      console.error(`SMTP delivery failed for open roster invitation ${invite.id}.`, error);
      res.status(502).json({ error: 'The roster invitation was saved but could not be emailed. Check SMTP configuration and try again.', db });
    }
  });

  app.post('/api/teams/:id/captain-payment-setup', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    const team = db.teams.find((entry) => entry.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found.' });
    if (team.captainAccountId !== identity.userId || !team.stripeCustomerId) {
      return res.status(403).json({ error: 'Only this team’s verified captain can set up its payment method.' });
    }
    const captain = db.players.find((entry) => entry.id === team.captainId && entry.teamId === team.id);
    if (!captain) return res.status(404).json({ error: 'Team captain registration not found.' });
    const captainPaymentDue = Math.max(
      0,
      (team.paymentMode === 'full'
        ? team.totalFee
        : Math.round((team.totalFee / Math.max(1, team.splitTargetPlayers)) * 100) / 100) -
        (captain.registrationPaidAmount || 0)
    );
    if (captainPaymentDue > 0 && captain.registrationStatus !== 'Complete') {
      try {
        const league = db.leagues.find((entry) => entry.id === team.leagueId);
        if (!league) return res.status(404).json({ error: 'League not found.' });
        const routing = await registrationPaymentRouting(league, captainPaymentDue);
        if (team.captainRegistrationSessionId) {
          const previousSession = await paymentClient.checkout.sessions.retrieve(
            team.captainRegistrationSessionId
          );
          if (previousSession.status === 'open' && previousSession.url) {
            const sameRouting =
              previousSession.metadata?.stripeDestinationAccountId ===
                routing.metadata.stripeDestinationAccountId &&
              previousSession.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents;
            if (sameRouting) return res.json({ checkoutUrl: previousSession.url });
            await paymentClient.checkout.sessions.expire(previousSession.id);
          }
          if (previousSession.status === 'complete') {
            return res.status(409).json({ error: 'Payment is processing. Refresh your registration shortly.' });
          }
        }
        const session = await paymentClient.checkout.sessions.create({
          mode: 'payment',
          customer: team.stripeCustomerId,
          allowed_payment_method_types: ['card'],
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
                unit_amount: Math.round(captainPaymentDue * 100),
                product_data: { name: `${team.name} registration payment` },
              },
            },
          ],
          payment_intent_data: {
            ...routing.paymentIntentData,
            capture_method: 'automatic',
            setup_future_usage: 'off_session',
            metadata: {
              purpose: 'team_captain_registration_payment',
              teamId: team.id,
              captainId: captain.id,
              captainAccountId: identity.userId,
              ...routing.metadata,
            },
          },
          metadata: {
            purpose: 'team_captain_registration_payment',
            teamId: team.id,
            captainId: captain.id,
            captainAccountId: identity.userId,
            ...routing.metadata,
          },
          success_url: `${appBaseUrl()}/programs?registrationPayment=success`,
          cancel_url: `${appBaseUrl()}/programs?registrationPayment=cancelled`,
        });
        if (!session.url) throw new Error('Stripe did not return a registration payment URL.');
        team.captainRegistrationSessionId = session.id;
        saveDatabase(db);
        return res.json({ checkoutUrl: session.url });
      } catch (error) {
        console.error(`Unable to create captain registration checkout for team ${team.id}.`, error);
        return res.status(502).json({
          error: registrationPaymentErrorMessage(error, 'Could not start secure registration payment. Please try again.'),
        });
      }
    }
    if (team.seasonFeeSettled || team.totalFee <= team.amountPaid) {
      return res.status(409).json({ error: 'This team has no outstanding season balance.' });
    }
    if (team.stripePaymentMethodId) return res.json({ complete: true });

    try {
      if (team.captainSetupSessionId) {
        const previousSession = await paymentClient.checkout.sessions.retrieve(team.captainSetupSessionId);
        if (previousSession.status === 'complete') {
          return res.status(409).json({ error: 'Card setup is processing. Refresh the team page shortly.' });
        }
        if (previousSession.status === 'open') {
          await paymentClient.checkout.sessions.expire(previousSession.id);
        }
      }
      const session = await paymentClient.checkout.sessions.create({
        mode: 'setup',
        customer: team.stripeCustomerId,
        allowed_payment_method_types: ['card'],
        currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
        metadata: {
          purpose: 'captain_payment_method',
          teamId: team.id,
          captainAccountId: identity.userId,
        },
        setup_intent_data: {
          metadata: {
            purpose: 'captain_payment_method',
            teamId: team.id,
            captainAccountId: identity.userId,
          },
        },
        success_url: `${appBaseUrl()}/programs?teamPaymentSetup=success`,
        cancel_url: `${appBaseUrl()}/programs?teamPaymentSetup=cancelled`,
      });
      if (!session.url) throw new Error('Stripe did not return a card setup URL.');
      team.captainSetupSessionId = session.id;
      saveDatabase(db);
      res.json({ checkoutUrl: session.url });
    } catch (error) {
      console.error(`Unable to create payment setup for team ${team.id}.`, error);
      res.status(502).json({ error: 'Could not start secure card setup. Please try again.' });
    }
  });

  app.post('/api/teams/:id/balance-checkout', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    const team = db.teams.find((entry) => entry.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found.' });
    const captain = db.players.find((entry) => entry.id === team.captainId && entry.teamId === team.id);
    if (!captain) return res.status(404).json({ error: 'Team captain registration not found.' });
    if (
      captain.email.trim().toLowerCase() !== identity.email ||
      (team.captainAccountId && team.captainAccountId !== identity.userId)
    ) {
      return res.status(403).json({ error: 'Only this team’s verified captain can pay its balance.' });
    }

    const amountDue = Math.max(0, Math.round((team.totalFee - team.amountPaid) * 100) / 100);
    if (amountDue <= 0) return res.json({ complete: true });
    const league = db.leagues.find((entry) => entry.id === team.leagueId);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    if (teamBalanceChargeLocks.has(team.id)) {
      return res.status(409).json({ error: 'A balance payment is already processing. Try again shortly.' });
    }

    teamBalanceChargeLocks.add(team.id);
    try {
      const routing = await registrationPaymentRouting(league, amountDue);
      if (team.balanceCheckoutSessionId) {
        const previousSession = await paymentClient.checkout.sessions.retrieve(team.balanceCheckoutSessionId);
        if (
          previousSession.status === 'open' &&
          team.balanceCheckoutAmountCents === Math.round(amountDue * 100) &&
          previousSession.metadata?.stripeDestinationAccountId ===
            routing.metadata.stripeDestinationAccountId &&
          previousSession.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents &&
          previousSession.url
        ) {
          return res.json({ checkoutUrl: previousSession.url });
        }
        if (previousSession.status === 'complete') {
          return res.status(409).json({ error: 'Payment is processing. Refresh your team balance shortly.' });
        }
        if (previousSession.status === 'open') {
          await paymentClient.checkout.sessions.expire(previousSession.id);
        }
      }

      if (!team.stripeCustomerId) {
        const customer = await paymentClient.customers.create({
          email: identity.email,
          name: captain.name,
          metadata: { teamId: team.id, leagueId: team.leagueId, captainAccountId: identity.userId },
        });
        team.stripeCustomerId = customer.id;
      }
      team.captainAccountId = identity.userId;
      team.registrationPaymentsRequireStripe = true;
      saveDatabase(db);
      const session = await paymentClient.checkout.sessions.create({
        mode: 'payment',
        customer: team.stripeCustomerId,
        allowed_payment_method_types: ['card'],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
              unit_amount: Math.round(amountDue * 100),
              product_data: { name: `${league.name} team balance — ${team.name}` },
            },
          },
        ],
        payment_intent_data: {
          ...routing.paymentIntentData,
          capture_method: 'automatic',
          setup_future_usage: 'off_session',
          metadata: {
            purpose: 'team_balance_checkout',
            teamId: team.id,
            leagueId: league.id,
            captainId: captain.id,
            captainAccountId: identity.userId,
            ...routing.metadata,
          },
        },
        metadata: {
          purpose: 'team_balance_checkout',
          teamId: team.id,
          leagueId: league.id,
          captainId: captain.id,
          captainAccountId: identity.userId,
          ...routing.metadata,
        },
        success_url: `${appBaseUrl()}/dashboard?balancePayment=success`,
        cancel_url: `${appBaseUrl()}/dashboard?balancePayment=cancelled`,
      });
      if (!session.url) throw new Error('Stripe did not return a team balance payment URL.');
      team.balanceCheckoutSessionId = session.id;
      team.balanceCheckoutAmountCents = Math.round(amountDue * 100);
      team.balanceCheckoutPaymentIntentId = undefined;
      saveDatabase(db);
      return res.json({ checkoutUrl: session.url });
    } catch (error) {
      console.error(`Unable to create team balance Checkout session for team ${team.id}.`, error);
      return res.status(502).json({
        error: registrationPaymentErrorMessage(error, 'Could not start secure balance payment. Please try again.'),
      });
    } finally {
      teamBalanceChargeLocks.delete(team.id);
    }
  });

  app.post('/api/registration-invites/:id/checkout', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    const invite = db.teamInvites.find(
      (entry) =>
        entry.id === req.params.id &&
        (entry.source === 'program-registration' || entry.source === 'open-roster') &&
        entry.invitedEmail?.toLowerCase() === identity.email
    );
    if (!invite) return res.status(404).json({ error: 'Invitation not found for this account.' });
    const dateOfBirth = req.body?.dateOfBirth;
    const waiverSignatureName = String(req.body?.waiverSignatureName || '').trim();
    if (!isEligibleAdultBirthDate(dateOfBirth)) {
      return res.status(400).json({ error: 'Participants must be 18 or older. Enter a valid date of birth.' });
    }
    if (req.body?.waiverSigned !== true || !waiverSignatureName || waiverSignatureName.length > 120) {
      return res.status(400).json({ error: 'Agree to the digital liability waiver and enter your legal name as signature.' });
    }
    if (invite.status === 'Accepted') {
      return res.status(409).json({ error: 'This invitation has already been paid and accepted.' });
    }
    if (invite.status === 'Declined') {
      return res.status(409).json({ error: 'This invitation is no longer available.' });
    }
    const team = db.teams.find((entry) => entry.id === invite.teamId);
    const league = db.leagues.find((entry) => entry.id === invite.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found.' });
    const opening = rosterOpeningForInvite(invite);
    if (invite.source === 'open-roster') {
      const pendingOpeningInvites = db.teamInvites.filter(
        (entry) =>
          entry.id !== invite.id &&
          entry.rosterOpeningId === opening?.id &&
          (entry.source === 'open-roster' || entry.source === 'open-roster-application') &&
          (entry.status === 'Pending' || entry.status === 'Payment Pending')
      ).length;
      if (
        !team ||
        !league ||
        !opening ||
        opening.status !== 'Open' ||
        (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) + pendingOpeningInvites >=
          Math.max(1, opening.playersNeeded ?? 1) ||
        remainingTeamGames(team.id, league.id) < 4
      ) {
        return res.status(409).json({ error: 'This open roster request is no longer available.' });
      }
    }
    const reservedRoster = teamRosterWithReservations(
      team.id,
      invite.id,
      invite.source === 'open-roster' ? opening?.id : undefined
    );
    const evaluation = evaluateTeamRosterAddition(team, league, reservedRoster, invite.invitedGender);
    if (
      !evaluation.allowed ||
      db.players.some(
        (player) =>
          player.leagueId === invite.leagueId &&
          player.email.trim().toLowerCase() === identity.email
      )
    ) {
      return res.status(409).json({ error: evaluation.reason || 'The team roster is full.' });
    }
    if (!invite.feeDue || invite.feeDue <= 0) {
      return res.status(400).json({ error: 'This invitation has no payable balance.' });
    }

    try {
      const routing = await registrationPaymentRouting(league, invite.feeDue);
      if (invite.checkoutSessionId) {
        const previousSession = await paymentClient.checkout.sessions.retrieve(invite.checkoutSessionId);
        if (previousSession.payment_status === 'paid') {
          return res.status(409).json({ error: 'Payment is complete and awaiting confirmation.' });
        }
        if (previousSession.status === 'open') {
          const sameRouting =
            previousSession.metadata?.stripeDestinationAccountId ===
              routing.metadata.stripeDestinationAccountId &&
            previousSession.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents;
          if (sameRouting && previousSession.url) return res.json({ checkoutUrl: previousSession.url });
          await paymentClient.checkout.sessions.expire(previousSession.id);
        }
      }
      const session = await paymentClient.checkout.sessions.create({
        mode: 'payment',
        payment_intent_data: { ...routing.paymentIntentData, capture_method: 'automatic' },
        customer_email: identity.email,
        allowed_payment_method_types: ['card'],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
              unit_amount: Math.round(invite.feeDue * 100),
              product_data: { name: `${invite.teamName} roster spot` },
            },
          },
        ],
        metadata: {
          purpose: 'roster_invite_payment',
          teamInviteId: invite.id,
          teamId: invite.teamId,
          ...routing.metadata,
        },
        success_url: `${appBaseUrl()}/programs?invitePayment=success`,
        cancel_url: `${appBaseUrl()}/programs?invitePayment=cancelled`,
      });
      if (!session.url) throw new Error('Stripe did not return a payment URL.');
      invite.status = 'Payment Pending';
      invite.checkoutSessionId = session.id;
      invite.invitedDateOfBirth = dateOfBirth;
      invite.waiverSignatureName = waiverSignatureName;
      invite.waiverSignedAt = new Date().toISOString();
      saveDatabase(db);
      res.json({ checkoutUrl: session.url });
    } catch (error) {
      console.error(`Unable to create Stripe checkout for team invite ${invite.id}.`, error);
      res.status(502).json({
        error: registrationPaymentErrorMessage(error, 'Could not start secure checkout. Please try again.'),
      });
    }
  });

  app.post('/api/registration-invites/:id/decline', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const invite = db.teamInvites.find(
      (entry) =>
        entry.id === req.params.id &&
        (entry.source === 'program-registration' || entry.source === 'open-roster') &&
        entry.invitedEmail?.toLowerCase() === identity.email
    );
    if (!invite) return res.status(404).json({ error: 'Invitation not found for this account.' });
    if (invite.status === 'Payment Pending') {
      return res.status(409).json({ error: 'Finish or cancel the open checkout before declining.' });
    }
    if (invite.status !== 'Pending') {
      return res.status(409).json({ error: 'This invitation can no longer be declined.' });
    }
    invite.status = 'Declined';
    saveDatabase(db);
    res.json({ ok: true });
  });

  app.post('/api/registration-invites/:id/accept', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const invite = db.teamInvites.find(
      (entry) =>
        entry.id === req.params.id &&
        (entry.source === 'program-registration' || entry.source === 'open-roster') &&
        entry.invitedEmail?.toLowerCase() === identity.email
    );
    if (!invite) return res.status(404).json({ error: 'Invitation not found for this account.' });
    const dateOfBirth = req.body?.dateOfBirth;
    const waiverSignatureName = String(req.body?.waiverSignatureName || '').trim();
    if (!isEligibleAdultBirthDate(dateOfBirth)) {
      return res.status(400).json({ error: 'Participants must be 18 or older. Enter a valid date of birth.' });
    }
    if (req.body?.waiverSigned !== true || !waiverSignatureName || waiverSignatureName.length > 120) {
      return res.status(400).json({ error: 'Agree to the digital liability waiver and enter your legal name as signature.' });
    }
    if (invite.status !== 'Pending') {
      return res.status(409).json({ error: 'This invitation is no longer available.' });
    }
    if ((invite.feeDue || 0) > 0) {
      return res.status(402).json({ error: 'Complete secure checkout to accept this paid invitation.' });
    }
    const team = db.teams.find((entry) => entry.id === invite.teamId);
    const league = db.leagues.find((entry) => entry.id === invite.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found.' });
    const opening = rosterOpeningForInvite(invite);
    const pendingOpeningInvites = db.teamInvites.filter(
      (entry) =>
        entry.id !== invite.id &&
        entry.rosterOpeningId === opening?.id &&
        (entry.source === 'open-roster' || entry.source === 'open-roster-application') &&
        (entry.status === 'Pending' || entry.status === 'Payment Pending')
    ).length;
    if (
      invite.source === 'open-roster' &&
      (!opening ||
        opening.status !== 'Open' ||
        (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) + pendingOpeningInvites >=
          Math.max(1, opening.playersNeeded ?? 1) ||
        remainingTeamGames(team.id, league.id) < 4)
    ) {
      return res.status(409).json({ error: 'This open roster request is no longer available.' });
    }
    const roster = teamRosterWithReservations(
      team.id,
      invite.id,
      invite.source === 'open-roster' ? opening?.id : undefined
    );
    const evaluation = evaluateTeamRosterAddition(team, league, roster, invite.invitedGender);
    if (
      !evaluation.allowed ||
      db.players.some(
        (player) =>
          player.leagueId === invite.leagueId &&
          player.email.trim().toLowerCase() === invite.invitedEmail?.trim().toLowerCase()
      )
    ) {
      return res.status(409).json({ error: evaluation.reason || 'The team roster is full.' });
    }
    const nowIso = new Date().toISOString();
    invite.invitedDateOfBirth = dateOfBirth;
    invite.waiverSignatureName = waiverSignatureName;
    invite.waiverSignedAt = nowIso;
    const player = registrationInvitePlayer(invite, team, league, nowIso);
    db.players.push(player);
    if (opening) releaseReplacedPlayer(opening, team, nowIso);
    closeRosterOpeningSlotForInvite(invite, player.id);
    invite.status = 'Accepted';
    markTeamRosterChanged(team, nowIso);
    setTeamConfirmation(team, league);
    saveDatabase(db);
    res.json({ ok: true, db });
  });

  app.post('/api/admin/leagues/:id/team-balance-due-date', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can change the team balance due date.' });
    }
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const { dueDate } = req.body as { dueDate?: unknown };
    if (
      typeof dueDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      !Number.isFinite(new Date(`${dueDate}T00:00:00.000Z`).getTime()) ||
      new Date(`${dueDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== dueDate
    ) {
      return res.status(400).json({ error: 'Choose a valid team balance due date.' });
    }
    league.teamBalanceDueDate = dueDate;
    saveDatabase(db);
    if (dueDate <= new Date().toISOString().slice(0, 10)) {
      await collectDueLeagueBalances();
    }
    return res.json({ db });
  });

  app.post('/api/admin/leagues/:id/charge-team-balances', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'This account is not authorized to start league payments.' });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const previousStatus = league.status;

    const chargeResults = await collectLeagueTeamBalances(
      league,
      paymentClient,
      new Date().toISOString().slice(0, 10)
    );
    const failed = chargeResults.some((result) =>
      ['payment-method-missing', 'payment-failed'].includes(result.status)
    );
    const confirmedTeams = db.teams.filter(
      (team) => team.leagueId === league.id && team.isConfirmed
    );
    if (
      confirmedTeams.length >= 2 &&
      !failed &&
      confirmedTeams.every((team) => team.seasonFeeSettled || team.amountPaid >= team.totalFee)
    ) {
      league.status = 'LIVE';
    }
    const waitlistNotification =
      previousStatus !== 'LIVE' && league.status === 'LIVE'
        ? await notifyWaitlistForLeague(league, 'started')
        : undefined;
    if (previousStatus !== league.status) saveDatabase(db);
    res.status(failed ? 207 : 200).json({ results: chargeResults, waitlistNotification });
  });

  app.post('/api/admin/rosters', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ error: 'Roster player details are required.' });
    }

    const { leagueId, teamId, name, email, gender, position } = body;
    const validPositions: Player['position'][] = ['GK', 'DEF', 'MID', 'FWD'];
    const playerPosition =
      typeof position === 'string' ? validPositions.find((candidate) => candidate === position) : undefined;
    if (
      typeof leagueId !== 'string' ||
      typeof teamId !== 'string' ||
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      (gender !== 'Male' && gender !== 'Female') ||
      !playerPosition
    ) {
      return res.status(400).json({ error: 'Enter a league, team, name, valid email, gender, and position.' });
    }

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedName || normalizedName.length > 100) {
      return res.status(400).json({ error: 'Player name must be between 1 and 100 characters.' });
    }
    if (
      normalizedEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (db.players.some((player) => player.email.trim().toLowerCase() === normalizedEmail)) {
      return res.status(409).json({ error: 'This email already belongs to a player. Use the existing transfer process for roster changes.' });
    }

    const league = db.leagues.find((entry) => entry.id === leagueId);
    const team = db.teams.find((entry) => entry.id === teamId && entry.leagueId === leagueId);
    if (!league || !team) {
      return res.status(404).json({ error: 'The selected team was not found in that league.' });
    }
    if (!canManageLeague(identity, league.id)) {
      return res.status(403).json({ error: 'Only the platform owner or assigned host can manage this roster.' });
    }
    if (team.registrationUnavailable) {
      return res.status(409).json({ error: 'Roster changes are disabled for a cancelled team registration.' });
    }

    const rosterPlayers = db.players.filter((player) => player.teamId === team.id);
    const evaluation = evaluateTeamRosterAddition(
      team,
      league,
      teamRosterWithReservations(team.id),
      gender
    );
    if (!evaluation.allowed) {
      return res.status(409).json({ error: evaluation.reason });
    }
    if (league.ownerUserId) {
      const capacityError = hostCapacityErrorForAddition(league.ownerUserId, {
        events: 0,
        teams: 0,
        players: 1,
      });
      if (capacityError) return res.status(409).json({ error: capacityError });
    }

    const nowIso = new Date().toISOString();
    const player: Player = {
      id: uid('pl'),
      name: normalizedName,
      email: normalizedEmail,
      teamId: team.id,
      leagueId: league.id,
      position: playerPosition,
      gender,
      jerseyNumber: Math.max(0, ...rosterPlayers.map((rosterPlayer) => rosterPlayer.jerseyNumber || 0)) + 1,
      isFreeAgent: false,
      skillRating: league.skillLevel,
      isCaptain: false,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: nowIso,
      lastMarketActionAt: nowIso,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: false,
      registrationPaidAmount: 0,
      registrationStatus: 'Pending Payment',
    };

    if (evaluation.shouldAutoFlipTo4M7F) {
      team.customMaleCap = 4;
      team.customFemaleCap = 7;
      team.autoFlippedCoEd = true;
    }
    if (!team.captainId) {
      team.captainId = player.id;
      team.captainName = player.name;
      player.isCaptain = true;
    }
    db.players.push(player);
    markTeamRosterChanged(team, nowIso);
    setTeamConfirmation(team, league);
    saveDatabase(db);
    return res.json(db);
  });

  app.post('/api/admin/teams', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ error: 'Team and captain details are required.' });
    }
    const { leagueId, teamName, captainName, captainEmail, gender, position } = body;
    const validPositions: Player['position'][] = ['GK', 'DEF', 'MID', 'FWD'];
    const captainPosition =
      typeof position === 'string' ? validPositions.find((candidate) => candidate === position) : undefined;
    if (
      typeof leagueId !== 'string' ||
      typeof teamName !== 'string' ||
      typeof captainName !== 'string' ||
      typeof captainEmail !== 'string' ||
      (gender !== 'Male' && gender !== 'Female') ||
      !captainPosition
    ) {
      return res.status(400).json({ error: 'Enter a league, team name, captain name, valid email, gender, and position.' });
    }

    const normalizedTeamName = teamName.trim();
    const normalizedCaptainName = captainName.trim();
    const normalizedEmail = captainEmail.trim().toLowerCase();
    if (!normalizedTeamName || normalizedTeamName.length > 100) {
      return res.status(400).json({ error: 'Team name must be between 1 and 100 characters.' });
    }
    if (!normalizedCaptainName || normalizedCaptainName.length > 100) {
      return res.status(400).json({ error: 'Captain name must be between 1 and 100 characters.' });
    }
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid captain email address.' });
    }

    const league = db.leagues.find((entry) => entry.id === leagueId);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    if (!canManageLeague(identity, league.id)) {
      return res.status(403).json({ error: 'Only the platform owner or assigned host can manage this league.' });
    }
    if (db.teams.some(
      (team) => team.leagueId === league.id && team.name.trim().toLowerCase() === normalizedTeamName.toLowerCase()
    )) {
      return res.status(409).json({ error: 'A team with this name already exists in the selected league.' });
    }
    if (db.players.some(
      (player) =>
        player.leagueId === league.id &&
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
        player.email.trim().toLowerCase() === normalizedEmail
    )) {
      return res.status(409).json({ error: 'This email is already registered in the selected league.' });
    }
    const teamLimit = Math.max(0, Math.floor(Number(league.maxTeams) || 0));
    if (teamCapacityCount(league.id) >= teamLimit) {
      return res.status(409).json({ error: 'This league has reached its team capacity.' });
    }
    if (league.ownerUserId) {
      const capacityError = hostCapacityErrorForAddition(league.ownerUserId, {
        events: 0,
        teams: 1,
        players: 1,
      });
      if (capacityError) return res.status(409).json({ error: capacityError });
    }

    const eligibility = checkDivisionGenderEligibility(league.division, gender);
    if (!eligibility.allowed) return res.status(400).json({ error: eligibility.reason });

    const nowIso = new Date().toISOString();
    const teamId = uid('tm');
    const captainId = uid('pl');
    const rosterLimit = Math.max(1, Math.floor(Number(league.rosterMaxCap) || 11));
    const minimumRoster = Math.max(1, Math.floor(Number(league.minPlayersToConfirm) || 1));
    const splitTargetPlayers = Math.min(rosterLimit, Math.max(10, minimumRoster));
    const totalFee = Math.max(0, Number(league.entryFeeTeam) || 0);
    const codePrefix = normalizedTeamName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4) || 'TEAM';
    let splitPayCode = '';
    do {
      splitPayCode = `${codePrefix}${randomInt(1000, 10000)}`;
    } while (db.teams.some((team) => team.splitPayCode === splitPayCode));

    const team: Team = {
      id: teamId,
      leagueId: league.id,
      name: normalizedTeamName,
      tag: normalizedTeamName.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'PFC',
      captainId,
      captainName: normalizedCaptainName,
      kitColor: '#10B981',
      kitColorName: 'Emerald',
      awayKitColor: '#FFFFFF',
      awayKitColorName: 'Away White',
      badgeStyle: 'Shield',
      bio: `${normalizedTeamName} — Competing in ${league.name}`,
      rosterLimit,
      rosterRevision: 0,
      rosterChemistrySince: nowIso,
      seasonObjectiveTitle: 'Build Momentum',
      seasonObjectiveDescription: 'Earn at least one point with a draw or win.',
      standbyWaitlist: [],
      splitPayCode,
      splitTargetPlayers,
      totalFee,
      amountPaid: 0,
      paymentMode: 'split',
      registrationPaymentsRequireStripe: totalFee > 0,
      registrationStatus: totalFee > 0 ? 'Pending Payment' : 'Complete',
      seasonFeeSettled: totalFee === 0,
      isConfirmed: false,
    };
    const rosterEvaluation = evaluateTeamRosterAddition(team, league, [], gender);
    if (!rosterEvaluation.allowed) {
      return res.status(400).json({ error: rosterEvaluation.reason });
    }
    if (rosterEvaluation.shouldAutoFlipTo4M7F) {
      team.customMaleCap = 4;
      team.customFemaleCap = 7;
      team.autoFlippedCoEd = true;
    }

    const captain: Player = {
      id: captainId,
      name: normalizedCaptainName,
      email: normalizedEmail,
      teamId,
      leagueId: league.id,
      position: captainPosition,
      gender,
      jerseyNumber: 10,
      skillRating: league.skillLevel,
      isCaptain: true,
      isFreeAgent: false,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: nowIso,
      lastMarketActionAt: nowIso,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: false,
      registrationPaidAmount: 0,
      registrationStatus: totalFee > 0 ? 'Pending Payment' : 'Complete',
    };

    db.teams.push(team);
    db.players.push(captain);
    saveDatabase(db);
    return res.json({ db, team, captain });
  });

  app.delete('/api/admin/leagues/:leagueId/participants/:playerId', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const league = db.leagues.find((entry) => entry.id === req.params.leagueId);
    if (!league) return res.status(404).json({ error: 'League, tournament, pickup session, or event not found.' });
    if (!canManageLeague(identity, league.id)) {
      return res.status(403).json({ error: 'Only the platform owner or assigned host can manage this competition.' });
    }
    const player = db.players.find(
      (entry) => entry.id === req.params.playerId && entry.leagueId === league.id
    );
    if (!player) return res.status(404).json({ error: 'Participant not found in this competition.' });
    const team = db.teams.find((entry) => entry.id === player.teamId && entry.leagueId === league.id);
    const removingCaptain = Boolean(team && (player.isCaptain || team.captainId === player.id));
    const pendingCheckoutIds = new Set<string>();
    if (player.registrationCheckoutSessionId) pendingCheckoutIds.add(player.registrationCheckoutSessionId);
    if (removingCaptain && team?.captainRegistrationSessionId) {
      pendingCheckoutIds.add(team.captainRegistrationSessionId);
    }
    if (removingCaptain && team?.balanceCheckoutSessionId) {
      pendingCheckoutIds.add(team.balanceCheckoutSessionId);
    }

    try {
      for (const sessionId of pendingCheckoutIds) {
        if (!stripe) {
          return res.status(503).json({
            error: 'Stripe is unavailable, so this participant’s pending payment cannot be safely cancelled.',
          });
        }
        const session = await stripe.checkout.sessions.retrieve(sessionId);
        if (session.status === 'open') {
          await stripe.checkout.sessions.expire(session.id);
          continue;
        }
        if (session.status === 'complete') {
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const paymentAlreadyRecorded =
            session.payment_status === 'paid' &&
            ((session.id === player.registrationCheckoutSessionId &&
              player.registrationStatus === 'Complete') ||
              (session.id === team?.captainRegistrationSessionId &&
                team.registrationStatus === 'Complete' &&
                team.captainPaymentIntentId === paymentIntentId) ||
              (session.id === team?.balanceCheckoutSessionId &&
                team.balanceCheckoutPaymentIntentId === paymentIntentId));
          if (!paymentAlreadyRecorded) {
            return res.status(409).json({
              error: 'A payment is finishing for this participant. Wait for its status to update, then retry removal.',
            });
          }
        }
      }
    } catch (error) {
      console.error(`Unable to verify pending checkout before removing participant ${player.id}.`, error);
      return res.status(502).json({ error: 'Could not safely check pending payments. Please try again.' });
    }

    if (team) {
      if (removingCaptain) {
        const replacementCaptain = db.players.find(
          (entry) => entry.teamId === team.id && entry.id !== player.id
        );
        for (const rosterPlayer of db.players) {
          if (rosterPlayer.teamId === team.id && rosterPlayer.id !== player.id) {
            rosterPlayer.isCaptain = rosterPlayer.id === replacementCaptain?.id;
          }
        }
        team.captainId = replacementCaptain?.id || '';
        team.captainName = replacementCaptain?.name || '';
        team.captainAccountId = undefined;
        team.captainSetupSessionId = undefined;
        team.captainRegistrationSessionId = undefined;
        team.stripeCustomerId = undefined;
        team.stripePaymentMethodId = undefined;
        team.balanceCheckoutSessionId = undefined;
        team.balanceCheckoutAmountCents = undefined;
        team.balanceCheckoutPaymentIntentId = undefined;
      }
      if (team.lineupPositions) {
        delete team.lineupPositions[player.id];
      }
      markTeamRosterChanged(team);
    }

    db.players = db.players.filter((entry) => entry.id !== player.id);
    db.directMessages = db.directMessages.filter(
      (entry) => entry.fromPlayerId !== player.id && entry.toPlayerId !== player.id
    );
    db.rsvps = db.rsvps.filter((entry) => entry.playerId !== player.id);
    db.motmVotes = db.motmVotes.filter(
      (entry) => entry.voterPlayerId !== player.id && entry.nomineePlayerId !== player.id
    );
    db.matchReactions = (db.matchReactions || []).filter((entry) => entry.playerId !== player.id);
    db.rides = db.rides.filter(
      (entry) => entry.riderPlayerId !== player.id && entry.driverPlayerId !== player.id
    );
    db.teamMessages = db.teamMessages
      .filter((entry) => entry.senderId !== player.id)
      .map((entry) => ({
        ...entry,
        replies: entry.replies?.filter((reply) => reply.senderId !== player.id),
      }));
    db.polls = db.polls.map((poll) => ({
      ...poll,
      options: poll.options.map((option) => ({
        ...option,
        voterIds: option.voterIds.filter((voterId) => voterId !== player.id),
      })),
    }));
    db.subRequests = db.subRequests
      .filter((entry) => entry.claimedByPlayerId !== player.id)
      .map((entry) => ({
        ...entry,
        applications: entry.applications?.filter((application) => application.playerId !== player.id),
      }));
    db.teamInvites = db.teamInvites.filter(
      (entry) =>
        entry.invitedPlayerId !== player.id &&
        entry.invitedByPlayerId !== player.id &&
        entry.applicantPlayerId !== player.id
    );
    db.freeAgentInvites = db.freeAgentInvites.filter(
      (entry) => entry.inviterPlayerId !== player.id
    );
    db.mutedPlayerIds = db.mutedPlayerIds.filter((playerId) => playerId !== player.id);
    const waitlistNotification =
      isPickupTournamentFormat(league.tournamentEventFormat)
        ? await notifyCapacityWaitlistForLeague(league, player.position)
        : 'none';
    saveDatabase(db);
    return res.json({ db, waitlistNotification });
  });

  app.post('/api/admin/leagues/:leagueId/teams/:teamId/cancel-registration', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const league = db.leagues.find((entry) => entry.id === req.params.leagueId);
    const team = db.teams.find(
      (entry) => entry.id === req.params.teamId && entry.leagueId === req.params.leagueId
    );
    if (!league || !team) return res.status(404).json({ error: 'Team or competition not found.' });
    if (!canManageLeague(identity, league.id)) {
      return res.status(403).json({ error: 'Only the platform owner or assigned host can manage this competition.' });
    }
    if (isPickupTournamentFormat(league.tournamentEventFormat)) {
      return res.status(409).json({ error: 'Remove pickup participants individually to release player capacity.' });
    }
    if (team.registrationUnavailable) {
      return res.status(409).json({ error: 'This team registration is already cancelled.' });
    }
    if (
      db.matches.some(
        (match) =>
          match.leagueId === league.id &&
          (match.homeTeamId === team.id || match.awayTeamId === team.id)
      )
    ) {
      return res.status(409).json({
        error: 'A team with scheduled or completed fixtures cannot be cancelled from registration management.',
      });
    }

    const pendingInvites = db.teamInvites.filter(
      (invite) =>
        invite.teamId === team.id &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
    );
    const checkoutSessionIds = Array.from(
      new Set(
        [
          team.captainRegistrationSessionId,
          team.balanceCheckoutSessionId,
          ...pendingInvites.map((invite) => invite.checkoutSessionId),
        ].filter(
          (sessionId): sessionId is string => Boolean(sessionId)
        )
      )
    );
    if (checkoutSessionIds.length > 0) {
      const paymentClient = stripe;
      if (!paymentClient) {
        return res.status(503).json({
          error: 'Stripe is unavailable, so pending team payments cannot be safely cancelled.',
        });
      }
      try {
        const sessions = await Promise.all(
          checkoutSessionIds.map((sessionId) =>
            paymentClient.checkout.sessions.retrieve(sessionId)
          )
        );
        for (const session of sessions) {
          if (session.status !== 'complete') continue;
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;
          const paymentAlreadyRecorded =
            session.payment_status === 'paid' &&
            ((session.id === team.captainRegistrationSessionId &&
              team.registrationStatus === 'Complete' &&
              team.captainPaymentIntentId === paymentIntentId) ||
              (session.id === team.balanceCheckoutSessionId &&
                team.balanceCheckoutPaymentIntentId === paymentIntentId) ||
              pendingInvites.some(
                (invite) =>
                  invite.checkoutSessionId === session.id &&
                  invite.status === 'Accepted' &&
                  invite.paymentIntentId === paymentIntentId
              ));
          if (!paymentAlreadyRecorded) {
            return res.status(409).json({
              error: 'A team payment is still processing. Wait for its status to update before cancelling.',
            });
          }
        }
        for (const session of sessions) {
          if (session.status === 'open') await paymentClient.checkout.sessions.expire(session.id);
        }
      } catch (error) {
        console.error(`Unable to cancel pending payments for team ${team.id}.`, error);
        return res.status(502).json({ error: 'Could not safely cancel pending team payments. Please try again.' });
      }
    }

    const cancelledAt = new Date().toISOString();
    team.registrationUnavailable = true;
    team.registrationCancelledAt = cancelledAt;
    for (const invite of pendingInvites) invite.status = 'Declined';
    for (const player of db.players) {
      if (player.teamId === team.id) player.registrationCancelledAt = cancelledAt;
    }
    const waitlistNotification = await notifyCapacityWaitlistForLeague(league);
    saveDatabase(db);
    return res.json({ db, waitlistNotification, refundRequiresManualReview: team.amountPaid > 0 });
  });

  app.patch('/api/admin/hosting-plans', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only the platform owner can configure organizer plans.' });
    }

    const plans = req.body?.plans;
    const features = req.body?.features;
    const addons = req.body?.addons;
    if (!Array.isArray(plans) || plans.length !== 3) {
      return res.status(400).json({ error: 'Submit all three organizer plans.' });
    }

    const expectedIds = new Set(['starter', 'league', 'club']);
    const normalizedPlans: HostingPlan[] = [];
    for (const plan of plans) {
      if (
        !plan ||
        typeof plan !== 'object' ||
        !expectedIds.delete(String(plan.id)) ||
        typeof plan.name !== 'string' ||
        !plan.name.trim() ||
        plan.name.trim().length > 80 ||
        typeof plan.description !== 'string' ||
        plan.description.length > 500 ||
        !Array.isArray(plan.features) ||
        plan.features.some(
          (feature: unknown) => typeof feature !== 'string' || !feature.trim() || feature.length > 160
        ) ||
        typeof plan.active !== 'boolean'
      ) {
        return res.status(400).json({ error: 'One or more organizer plan fields are invalid.' });
      }

      const prices: Array<number | null> = [
        plan.monthlyPriceCad,
        plan.perSeasonPriceCad,
        plan.perEventPriceCad,
        plan.promoPriceCad === undefined ? null : plan.promoPriceCad,
      ];
      if (
        prices.some(
          (price) =>
            price !== null &&
            (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > 100000)
        )
      ) {
        return res.status(400).json({ error: 'Plan prices must be between $0 and $100,000 CAD, or unset.' });
      }
      if (
        typeof plan.platformFeePercent !== 'number' ||
        !Number.isFinite(plan.platformFeePercent) ||
        plan.platformFeePercent < 0 ||
        plan.platformFeePercent > 100
      ) {
        return res.status(400).json({ error: 'Registration platform fees must be between 0% and 100%.' });
      }
      if (
        plan.promoTargetPlanId !== undefined &&
        plan.promoTargetPlanId !== null &&
        !['starter', 'league', 'club'].includes(String(plan.promoTargetPlanId))
      ) {
        return res.status(400).json({ error: 'Choose a valid plan for the promo unlock.' });
      }
      if (
        plan.promoPurchaseTermMonths !== undefined &&
        !isValidHostingPromoTerm(plan.promoPurchaseTermMonths)
      ) {
        return res.status(400).json({ error: 'Promo purchase terms must be a whole number from 1 to 24 months.' });
      }
      if (
        plan.promoTermMonths !== undefined &&
        !isValidHostingPromoTerm(plan.promoTermMonths)
      ) {
        return res.status(400).json({ error: 'Promo access terms must be a whole number from 1 to 24 months.' });
      }
      if (
        plan.promoEndsAt !== undefined &&
        plan.promoEndsAt !== null &&
        (typeof plan.promoEndsAt !== 'string' || !Number.isFinite(Date.parse(plan.promoEndsAt)))
      ) {
        return res.status(400).json({ error: 'Choose a valid promo expiration date and time.' });
      }

      normalizedPlans.push({
        id: plan.id,
        name: plan.name.trim(),
        description: plan.description.trim(),
        monthlyPriceCad: plan.monthlyPriceCad,
        perSeasonPriceCad: plan.perSeasonPriceCad,
        perEventPriceCad: plan.perEventPriceCad,
        promoPriceCad: plan.promoPriceCad === undefined ? null : plan.promoPriceCad,
        promoPurchaseTermMonths: plan.promoPurchaseTermMonths === undefined
          ? 4
          : Number(plan.promoPurchaseTermMonths),
        promoTargetPlanId: plan.promoTargetPlanId || null,
        promoTermMonths: plan.promoTermMonths === undefined ? 4 : Number(plan.promoTermMonths),
        promoEndsAt: plan.promoEndsAt || null,
        features: plan.features.map((feature: string) => feature.trim()),
        featureIds: Array.isArray(plan.featureIds)
          ? plan.featureIds.filter((id: unknown) => typeof id === 'string')
          : [],
        maxEvents: plan.maxEvents === null || Number.isInteger(Number(plan.maxEvents)) ? (plan.maxEvents === null ? null : Number(plan.maxEvents)) : undefined,
        maxTeams: plan.maxTeams === null || Number.isInteger(Number(plan.maxTeams)) ? (plan.maxTeams === null ? null : Number(plan.maxTeams)) : undefined,
        maxPlayers: plan.maxPlayers === null || Number.isInteger(Number(plan.maxPlayers)) ? (plan.maxPlayers === null ? null : Number(plan.maxPlayers)) : undefined,
        platformFee: `${plan.platformFeePercent}%`,
        platformFeePercent: plan.platformFeePercent,
        uiLayouts: Number.isInteger(Number(plan.uiLayouts)) ? Number(plan.uiLayouts) : undefined,
        annualPerk: typeof plan.annualPerk === 'string' ? plan.annualPerk.trim().slice(0, 160) : undefined,
        active: plan.active,
      });
    }
    if (expectedIds.size > 0) {
      return res.status(400).json({ error: 'Submit each organizer plan exactly once.' });
    }
    for (const plan of normalizedPlans) {
      if (plan.promoPriceCad === null && !plan.promoTargetPlanId) continue;
      const targetPlan = normalizedPlans.find((candidate) => candidate.id === plan.promoTargetPlanId);
      const promoPrice = plan.promoPriceCad ??
        (plan.perSeasonPriceCad === null
          ? null
          : plan.perSeasonPriceCad * (plan.promoPurchaseTermMonths || 4) / 4);
      if (
        promoPrice === null ||
        promoPrice <= 0 ||
        !targetPlan ||
        targetPlan.id === plan.id
      ) {
        return res.status(400).json({
          error: `Configure a payable promo price and a different unlock plan for ${plan.name}.`,
        });
      }
    }

    if (features !== undefined) {
      if (!Array.isArray(features)) {
        return res.status(400).json({ error: 'Submit a valid organizer feature list.' });
      }
      const normalizedFeatures: HostingFeature[] = [];
      const featureIds = new Set<string>();
      for (const feature of features) {
        if (
          !feature ||
          typeof feature !== 'object' ||
          typeof feature.id !== 'string' ||
          !/^[-a-z0-9]+$/i.test(feature.id) ||
          typeof feature.title !== 'string' ||
          !feature.title.trim() ||
          feature.title.trim().length > 120 ||
          typeof feature.description !== 'string' ||
          (feature.id.startsWith('custom-') && !feature.description.trim()) ||
          feature.description.trim().length > 500 ||
          !Array.isArray(feature.planIds) ||
          feature.planIds.some((id: unknown) => !['starter', 'league', 'club'].includes(String(id))) ||
          (feature.standalonePriceCad !== undefined &&
            feature.standalonePriceCad !== null &&
            (typeof feature.standalonePriceCad !== 'number' ||
              !Number.isFinite(feature.standalonePriceCad) ||
              feature.standalonePriceCad < 0 ||
              feature.standalonePriceCad > 10000)) ||
          (feature.id === 'link-your-league' &&
            (feature.planIds.length !== 1 || feature.planIds[0] !== 'club'))
        ) {
          return res.status(400).json({ error: 'One or more feature settings are invalid.' });
        }
        if (featureIds.has(feature.id)) {
          return res.status(400).json({ error: 'Feature IDs must be unique.' });
        }
        featureIds.add(feature.id);
        normalizedFeatures.push({
          id: feature.id,
          title: feature.title.trim(),
          description: feature.description.trim(),
          standalonePriceCad: feature.id === 'link-your-league'
            ? null
            : feature.standalonePriceCad ?? null,
          planIds: Array.from(new Set(feature.planIds as HostingPlan['id'][])).filter((id) =>
            ['starter', 'league', 'club'].includes(id)
          ),
        });
      }
      if (!normalizedFeatures.some((feature) => feature.id === 'link-your-league')) {
        const linkFeature = createDefaultHostingFeatures().find(
          (feature) => feature.id === 'link-your-league'
        );
        if (linkFeature) normalizedFeatures.push(linkFeature);
      }
      db.hostingFeatures = normalizedFeatures;
    }
    if (addons !== undefined) {
      if (!Array.isArray(addons) || addons.length !== DEFAULT_HOSTING_ADDONS.length) {
        return res.status(400).json({ error: 'Submit all organizer add-ons.' });
      }
      const expectedAddonIds = new Set(DEFAULT_HOSTING_ADDONS.map((addon) => addon.id));
      const normalizedAddons: HostingAddon[] = [];
      for (const addon of addons) {
        if (
          !addon ||
          typeof addon !== 'object' ||
          typeof addon.id !== 'string' ||
          !expectedAddonIds.delete(addon.id) ||
          typeof addon.title !== 'string' ||
          !addon.title.trim() ||
          addon.title.trim().length > 100 ||
          typeof addon.description !== 'string' ||
          !addon.description.trim() ||
          addon.description.trim().length > 300 ||
          typeof addon.priceLabel !== 'string' ||
          !addon.priceLabel.trim() ||
          addon.priceLabel.trim().length > 80
        ) {
          return res.status(400).json({ error: 'One or more organizer add-on fields are invalid.' });
        }
        normalizedAddons.push({
          id: addon.id,
          title: addon.title.trim(),
          description: addon.description.trim(),
          priceLabel: addon.priceLabel.trim(),
        });
      }
      if (expectedAddonIds.size > 0) {
        return res.status(400).json({ error: 'Submit each organizer add-on exactly once.' });
      }
      db.hostingAddons = normalizedAddons;
    }
    const linkLeagueOffering = req.body?.linkLeagueOffering;
    if (linkLeagueOffering !== undefined) {
      if (
        !linkLeagueOffering ||
        typeof linkLeagueOffering !== 'object' ||
        typeof linkLeagueOffering.active !== 'boolean' ||
        typeof linkLeagueOffering.public !== 'boolean' ||
        typeof linkLeagueOffering.priceCad !== 'number' ||
        !Number.isFinite(linkLeagueOffering.priceCad) ||
        linkLeagueOffering.priceCad <= 0 ||
        linkLeagueOffering.priceCad > 10000 ||
        typeof linkLeagueOffering.title !== 'string' ||
        !linkLeagueOffering.title.trim() ||
        linkLeagueOffering.title.trim().length > 100 ||
        typeof linkLeagueOffering.description !== 'string' ||
        !linkLeagueOffering.description.trim() ||
        linkLeagueOffering.description.trim().length > 500
      ) {
        return res.status(400).json({ error: 'Configure a valid Link Your League offer.' });
      }
      db.linkLeagueOffering = {
        active: linkLeagueOffering.active,
        public: linkLeagueOffering.public,
        priceCad: linkLeagueOffering.priceCad,
        title: linkLeagueOffering.title.trim(),
        description: linkLeagueOffering.description.trim(),
      };
    }
    const platformFeeAddonOffer = req.body?.platformFeeAddonOffer;
    if (platformFeeAddonOffer !== undefined) {
      if (
        !platformFeeAddonOffer ||
        typeof platformFeeAddonOffer !== 'object' ||
        typeof platformFeeAddonOffer.active !== 'boolean' ||
        typeof platformFeeAddonOffer.monthlyPriceCad !== 'number' ||
        !Number.isFinite(platformFeeAddonOffer.monthlyPriceCad) ||
        platformFeeAddonOffer.monthlyPriceCad < 0 ||
        platformFeeAddonOffer.monthlyPriceCad > 10000 ||
        (platformFeeAddonOffer.active && platformFeeAddonOffer.monthlyPriceCad <= 0) ||
        typeof platformFeeAddonOffer.title !== 'string' ||
        !platformFeeAddonOffer.title.trim() ||
        platformFeeAddonOffer.title.trim().length > 100 ||
        typeof platformFeeAddonOffer.description !== 'string' ||
        !platformFeeAddonOffer.description.trim() ||
        platformFeeAddonOffer.description.trim().length > 500
      ) {
        return res.status(400).json({ error: 'Configure a valid monthly no-percentage-fee add-on.' });
      }
      db.platformFeeAddonOffer = {
        active: platformFeeAddonOffer.active,
        monthlyPriceCad: platformFeeAddonOffer.monthlyPriceCad,
        title: platformFeeAddonOffer.title.trim(),
        description: platformFeeAddonOffer.description.trim(),
      };
    }
    if (features !== undefined) {
      for (const plan of normalizedPlans) {
        const selectedFeatures = (db.hostingFeatures || []).filter((feature) =>
          feature.planIds.includes(plan.id)
        );
        plan.featureIds = selectedFeatures.map((feature) => feature.id);
        plan.features = selectedFeatures.map((feature) => feature.title);
        plan.uiLayouts = selectedFeatures.filter((feature) =>
          feature.id.startsWith('layout-')
        ).length;
      }
    }
    db.hostingPlans = normalizedPlans;
    db.schemaVersion = Math.max(db.schemaVersion || 0, 7);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/admin/hosting-promos', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only the platform owner can issue organizer promo codes.' });
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const discountPercent = Number(req.body?.discountPercent);
    const monthsGranted = Number(req.body?.monthsGranted);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
      return res.status(400).json({ error: 'Promo codes must be 3–32 letters, numbers, dashes, or underscores.' });
    }
    if (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 100) {
      return res.status(400).json({ error: 'Choose a discount from 1% to 100%.' });
    }
    if (!Number.isInteger(monthsGranted) || monthsGranted < 1 || monthsGranted > 24) {
      return res.status(400).json({ error: 'Choose a discount duration from 1 to 24 months.' });
    }
    db.hostingPromoCodes = db.hostingPromoCodes || [];
    if (db.hostingPromoCodes.some((promo) => promo.code === code)) {
      return res.status(409).json({ error: 'That organizer promo code already exists.' });
    }
    const promo: HostingPromoCode = {
      id: uid('hosting_promo'),
      code,
      discountPercent,
      monthsGranted,
      active: true,
      redeemedByUserIds: [],
      createdAt: new Date().toISOString(),
    };
    db.hostingPromoCodes.push(promo);
    saveDatabase(db);
    return res.json(db);
  });

  app.patch('/api/admin/hosting-promos/:id', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only the platform owner can manage organizer promo codes.' });
    }
    const promo = db.hostingPromoCodes?.find((entry) => entry.id === req.params.id);
    if (!promo) return res.status(404).json({ error: 'Organizer promo code not found.' });
    if (typeof req.body?.active !== 'boolean') {
      return res.status(400).json({ error: 'Choose whether the organizer promo code is active or paused.' });
    }
    promo.active = req.body.active;
    saveDatabase(db);
    return res.json(db);
  });

  app.delete('/api/admin/hosting-promos/:id', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only the platform owner can delete organizer promo codes.' });
    }
    const promoIndex = db.hostingPromoCodes?.findIndex((entry) => entry.id === req.params.id) ?? -1;
    if (promoIndex < 0) return res.status(404).json({ error: 'Organizer promo code not found.' });
    if (
      db.hostingSubscriptions.some(
        (subscription) =>
          subscription.hostingPromoCodeId === req.params.id && subscription.status === 'pending'
      )
    ) {
      return res.status(409).json({
        error: 'This code is attached to an open checkout. Pause it instead of deleting it until checkout completes.',
      });
    }
    db.hostingPromoCodes?.splice(promoIndex, 1);
    saveDatabase(db);
    return res.json(db);
  });

  app.get('/api/hosting/stripe-connect/authorize', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Organizer access is required to connect Stripe.' });
    }
    if (!stripe || !process.env.STRIPE_CONNECT_CLIENT_ID) {
      return res.status(503).json({
        error: 'Stripe Connect is not configured. Set STRIPE_CONNECT_CLIENT_ID and register the callback URL.',
      });
    }
    const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
    if (!profile?.setupCompletedAt) {
      return res.status(409).json({ error: 'Complete organizer onboarding before connecting Stripe.' });
    }
    const state = randomBytes(32).toString('hex');
    profile.stripeConnectState = state;
    profile.stripeConnectStateExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    saveDatabase(db);
    const authorizeUrl = new URL('https://connect.stripe.com/oauth/authorize');
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('client_id', process.env.STRIPE_CONNECT_CLIENT_ID);
    authorizeUrl.searchParams.set('scope', 'read_write');
    authorizeUrl.searchParams.set('state', state);
    authorizeUrl.searchParams.set('redirect_uri', `${appBaseUrl()}/api/hosting/stripe-connect/callback`);
    return res.json({ authorizeUrl: authorizeUrl.toString() });
  });

  app.get('/api/hosting/stripe-connect/callback', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const stateExpiry = Date.parse(profile?.stripeConnectStateExpiresAt || '');
    if (
      !profile ||
      !state ||
      !profile.stripeConnectState ||
      state !== profile.stripeConnectState ||
      !Number.isFinite(stateExpiry) ||
      stateExpiry <= Date.now()
    ) {
      return res.redirect(`${appBaseUrl()}/admin?stripeConnect=invalid`);
    }
    profile.stripeConnectState = undefined;
    profile.stripeConnectStateExpiresAt = undefined;
    saveDatabase(db);
    if (req.query.error) return res.redirect(`${appBaseUrl()}/admin?stripeConnect=denied`);
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!stripe || !code) return res.redirect(`${appBaseUrl()}/admin?stripeConnect=error`);
    try {
      const token = await stripe.oauth.token({ grant_type: 'authorization_code', code });
      if (!token.stripe_user_id) throw new Error('Stripe Connect authorization returned no account ID.');
      const account = await stripe.accounts.retrieve(token.stripe_user_id);
      if ('deleted' in account) throw new Error('Stripe returned a deleted connected account.');
      profile.stripeAccountId = account.id;
      profile.stripeAccountChargesEnabled = account.charges_enabled;
      profile.stripeAccountPayoutsEnabled = account.payouts_enabled;
      profile.stripeAccountConnectedAt = new Date().toISOString();
      saveDatabase(db);
      return res.redirect(`${appBaseUrl()}/admin?stripeConnect=success`);
    } catch (error) {
      console.error(`Unable to connect Stripe for host ${identity.userId}.`, error);
      return res.redirect(`${appBaseUrl()}/admin?stripeConnect=error`);
    }
  });

  app.post('/api/hosting/platform-fee-addon/checkout', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Organizer access is required to purchase this add-on.' });
    }
    const offer = db.platformFeeAddonOffer;
    if (!offer?.active || offer.monthlyPriceCad <= 0) {
      return res.status(409).json({ error: 'The no-percentage-fee add-on is not currently available.' });
    }
    if (activePlatformFeeAddon(identity.userId)) {
      return res.json({ alreadyActive: true, message: 'Your no-percentage-fee add-on is already active.' });
    }
    if (
      db.platformFeeAddonSubscriptions?.some(
        (subscription) => subscription.userId === identity.userId && subscription.status === 'past_due'
      )
    ) {
      return res.status(409).json({
        error: 'Resolve or cancel the existing no-percentage-fee subscription before starting another.',
      });
    }
    const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
    if (!profile?.stripeAccountId) {
      return res.status(409).json({ error: 'Connect a Stripe account before purchasing this add-on.' });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    try {
      const account = await paymentClient.accounts.retrieve(profile.stripeAccountId);
      if ('deleted' in account || !account.charges_enabled || !account.payouts_enabled) {
        return res.status(409).json({ error: 'Finish Stripe account setup before purchasing this add-on.' });
      }
      const pending = db.platformFeeAddonSubscriptions?.find(
        (subscription) => subscription.userId === identity.userId && subscription.status === 'pending'
      );
      if (pending?.stripeCheckoutSessionId) {
        const previousSession = await paymentClient.checkout.sessions.retrieve(pending.stripeCheckoutSessionId);
        if (previousSession.status === 'open' && previousSession.url) {
          return res.json({ checkoutUrl: previousSession.url });
        }
        if (previousSession.status === 'complete' && previousSession.payment_status === 'paid') {
          return res.status(409).json({
            error: 'Stripe is confirming your add-on subscription. Refresh this page before trying again.',
          });
        }
        pending.status = 'cancelled';
      }
      const subscription: PlatformFeeAddonSubscription = {
        userId: identity.userId,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      db.platformFeeAddonSubscriptions = db.platformFeeAddonSubscriptions || [];
      db.platformFeeAddonSubscriptions.push(subscription);
      const metadata = { purpose: 'platform_fee_addon', userId: identity.userId };
      const checkout = await paymentClient.checkout.sessions.create({
        mode: 'subscription',
        customer_email: identity.email,
        line_items: [{
          quantity: 1,
          price_data: {
            currency: 'cad',
            unit_amount: Math.round(offer.monthlyPriceCad * 100),
            recurring: { interval: 'month' },
            product_data: { name: offer.title },
          },
        }],
        metadata,
        subscription_data: { metadata },
        success_url: `${appBaseUrl()}/admin?platform-fee-addon=success`,
        cancel_url: `${appBaseUrl()}/admin?platform-fee-addon=cancelled`,
      });
      if (!checkout.url) throw new Error('Stripe did not return an add-on checkout URL.');
      subscription.stripeCheckoutSessionId = checkout.id;
      saveDatabase(db);
      return res.json({ checkoutUrl: checkout.url });
    } catch (error) {
      console.error(`Unable to create platform fee add-on checkout for host ${identity.userId}.`, error);
      return res.status(500).json({ error: 'Could not open add-on checkout. Please try again.' });
    }
  });

  app.post('/api/hosting/platform-fee-addon/cancel', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Organizer access is required to manage this add-on.' });
    }
    const subscription = db.platformFeeAddonSubscriptions?.find(
      (entry) =>
        entry.userId === identity.userId &&
        (entry.status === 'active' || entry.status === 'past_due')
    );
    if (!subscription?.stripeSubscriptionId) {
      return res.status(404).json({ error: 'No active no-percentage-fee add-on was found.' });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    try {
      const updated = await paymentClient.subscriptions.update(subscription.stripeSubscriptionId, {
        cancel_at_period_end: true,
      });
      const periodEnd = updated.items.data
        .map((item) => item.current_period_end)
        .filter((timestamp) => timestamp > 0)
        .sort((left, right) => left - right)[0];
      subscription.cancelAtPeriodEnd = true;
      if (periodEnd) subscription.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
      saveDatabase(db);
      const visibleLeagueIds = await visibleLeagueIdsForRequest(req, identity);
      return res.json({ db: scopeLeagueDatabase(db, visibleLeagueIds, identity) });
    } catch (error) {
      console.error(`Unable to schedule platform fee add-on cancellation for host ${identity.userId}.`, error);
      return res.status(500).json({ error: 'Could not schedule add-on cancellation. Please try again.' });
    }
  });

  app.post('/api/hosting/checkout', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Only organizer accounts can purchase hosting plans.' });
    }
    if (req.body?.safetyAcknowledged !== true) {
      return res.status(400).json({ error: 'Acknowledge the safe-play notice before opening checkout.' });
    }
    const hostProfile = db.hostProfiles.find((profile) => profile.userId === identity.userId);
    if (hostProfile?.status === 'paused') {
      return res.status(403).json({ error: 'Hosting checkout is unavailable while your organizer account is paused.' });
    }

    const plan = db.hostingPlans.find(
      (entry) => entry.id === req.body?.planId && entry.active
    );
    const billingCycle = req.body?.billingCycle as HostingSubscription['billingCycle'] | undefined;
    if (!plan || !billingCycle || !['monthly', 'season', 'promo'].includes(billingCycle)) {
      return res.status(400).json({ error: 'Choose an available organizer plan and billing cycle.' });
    }
    const promoTargetPlan =
      billingCycle === 'promo' && plan.promoTargetPlanId
        ? db.hostingPlans.find(
            (entry) => entry.id === plan.promoTargetPlanId && entry.active && entry.id !== plan.id
          )
        : undefined;
    const promoPurchaseTermMonths =
      billingCycle === 'promo' ? plan.promoPurchaseTermMonths ?? 4 : undefined;
    if (
      promoPurchaseTermMonths !== undefined &&
      !isValidHostingPromoTerm(promoPurchaseTermMonths)
    ) {
      return res.status(409).json({ error: 'The configured promo purchase term is invalid.' });
    }
    const promoBaseSeasonPrice = plan.perSeasonPriceCad;
    const promoPrice =
      plan.promoPriceCad ??
      (promoBaseSeasonPrice === null || promoBaseSeasonPrice === undefined || promoPurchaseTermMonths === undefined
        ? null
        : promoBaseSeasonPrice * promoPurchaseTermMonths / 4);
    if (billingCycle === 'promo' && (!promoTargetPlan || !promoPrice || promoPrice <= 0)) {
      return res.status(409).json({
        error: 'This plan does not have an active Super Admin promo unlock configured.',
      });
    }
    if (
      billingCycle === 'promo' &&
      plan.promoEndsAt &&
      Date.parse(plan.promoEndsAt) <= Date.now()
    ) {
      return res.status(409).json({ error: 'This plan promo has expired.' });
    }
    const requestedTermMonths = Number(req.body?.billingTermMonths);
    const seasonTermMonths =
      billingCycle === 'season' && [4, 8, 12].includes(requestedTermMonths)
        ? requestedTermMonths as 4 | 8 | 12
        : undefined;
    if (billingCycle === 'season' && !seasonTermMonths) {
      return res.status(400).json({ error: 'Choose a season length of 4, 8, or 12 months.' });
    }
    const promoTermMonths =
      billingCycle === 'promo' ? plan.promoTermMonths ?? 4 : undefined;
    if (promoTermMonths !== undefined && !isValidHostingPromoTerm(promoTermMonths)) {
      return res.status(409).json({ error: 'The configured promo access term is invalid.' });
    }
    const billingTermMonths = seasonTermMonths || promoTermMonths;
    const accessPlan = promoTargetPlan || plan;
    const activeHostingSubscription = db.hostingSubscriptions.find((subscription) => {
      if (subscription.userId !== identity.userId || subscription.status !== 'active') return false;
      if (subscription.startsAt && Date.parse(subscription.startsAt) > Date.now()) return false;
      const expiry = subscription.expiresAt || subscription.currentPeriodEnd;
      return !expiry || Date.parse(expiry) > Date.now();
    });
    if (activeHostingSubscription && billingCycle !== 'promo') {
      const activePlanName =
        db.hostingPlans.find((entry) => entry.id === activeHostingSubscription.planId)?.name ||
        'hosting';
      return res.json({
        alreadyActive: true,
        message: `You already have an active ${activePlanName} plan.`,
      });
    }
    const queuedPromo = db.hostingSubscriptions.find((subscription) =>
      subscription.userId === identity.userId &&
      subscription.billingCycle === 'promo' &&
      subscription.status === 'active' &&
      Boolean(subscription.startsAt && Date.parse(subscription.startsAt) > Date.now()) &&
      (!subscription.expiresAt || Date.parse(subscription.expiresAt) > Date.now())
    );
    if (billingCycle === 'promo' && queuedPromo) {
      return res.status(409).json({
        error: 'A promo plan is already queued to start after your current access ends.',
      });
    }
    const submittedPromoCode =
      typeof req.body?.promoCode === 'string' ? req.body.promoCode.trim().toUpperCase() : '';
    let hostingPromo: HostingPromoCode | undefined;
    if (submittedPromoCode) {
      if (billingCycle !== 'monthly') {
        return res.status(409).json({ error: 'Organizer promo codes apply to monthly subscriptions only.' });
      }
      hostingPromo = db.hostingPromoCodes?.find(
        (promo) => promo.active && promo.code === submittedPromoCode
      );
      if (!hostingPromo) return res.status(404).json({ error: 'That organizer promo code is not active.' });
      if (hostingPromo.redeemedByUserIds.includes(identity.userId)) {
        return res.status(409).json({ error: 'This organizer promo code has already been used on your account.' });
      }
      const hasAssignedDiscount = db.hostPerks.some(
        (perk) =>
          perk.userId === identity.userId &&
          perk.type === 'discount' &&
          !perk.revokedAt &&
          (!perk.startsAt || Date.parse(perk.startsAt) <= Date.now()) &&
          (!perk.expiresAt || Date.parse(perk.expiresAt) > Date.now())
      );
      if (hasAssignedDiscount) {
        return res.status(409).json({
          error: 'Organizer promo codes cannot be combined with an existing Super-Admin discount.',
        });
      }
    }
    const price =
      billingCycle === 'monthly'
        ? plan.monthlyPriceCad
        : billingCycle === 'season'
          ? plan.perSeasonPriceCad === null || plan.perSeasonPriceCad === undefined
            ? null
            : plan.perSeasonPriceCad * (seasonTermMonths! / 4)
          : promoPrice;
    if (price === null || price === undefined || !Number.isFinite(price) || price <= 0) {
      return res.status(409).json({ error: 'The platform owner has not configured a payable price for this option.' });
    }

    let expiresAt: string | undefined;
    if (billingCycle === 'promo' && activeHostingSubscription) {
      const activeEnd = activeHostingSubscription.billingCycle === 'monthly'
        ? activeHostingSubscription.currentPeriodEnd
        : activeHostingSubscription.expiresAt || activeHostingSubscription.currentPeriodEnd;
      const activeEndTime = activeEnd ? Date.parse(activeEnd) : Number.NaN;
      if (!Number.isFinite(activeEndTime) || activeEndTime <= Date.now()) {
        return res.status(409).json({
          error: 'Your active plan has no valid end date, so a promo cannot be queued safely.',
        });
      }
      if (activeHostingSubscription.billingCycle === 'monthly' &&
        !activeHostingSubscription.stripeSubscriptionId) {
        return res.status(409).json({
          error: 'Your monthly plan cannot be queued because its Stripe subscription is unavailable.',
        });
      }
    } else if (billingCycle === 'season') {
      const seasonEnd = new Date();
      const dayOfMonth = seasonEnd.getUTCDate();
      seasonEnd.setUTCDate(1);
      seasonEnd.setUTCMonth(seasonEnd.getUTCMonth() + seasonTermMonths!);
      const lastDayOfMonth = new Date(Date.UTC(
        seasonEnd.getUTCFullYear(),
        seasonEnd.getUTCMonth() + 1,
        0
      )).getUTCDate();
      seasonEnd.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth));
      seasonEnd.setUTCHours(23, 59, 59, 999);
      expiresAt = seasonEnd.toISOString();
    }

    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    const pendingCheckouts = db.hostingSubscriptions.filter(
      (subscription) =>
        subscription.userId === identity.userId &&
        subscription.status === 'pending' &&
        subscription.stripeCheckoutSessionId
    );
    for (const pendingCheckout of pendingCheckouts) {
      const sessionId = pendingCheckout.stripeCheckoutSessionId;
      if (!sessionId) continue;
      const priorSession = await paymentClient.checkout.sessions.retrieve(sessionId);
      if (priorSession.status === 'open' && priorSession.url) {
        const sameOffer =
          pendingCheckout.planId === accessPlan.id &&
          pendingCheckout.billingCycle === billingCycle &&
          (billingCycle !== 'promo' || pendingCheckout.promoSourcePlanId === plan.id) &&
          (billingCycle !== 'season' || pendingCheckout.billingTermMonths === seasonTermMonths) &&
          (billingCycle !== 'promo' || pendingCheckout.billingTermMonths === promoTermMonths) &&
          (billingCycle !== 'promo' || pendingCheckout.promoPurchaseTermMonths === promoPurchaseTermMonths) &&
          pendingCheckout.expiresAt === expiresAt &&
          pendingCheckout.hostingPromoCodeId === hostingPromo?.id;
        if (sameOffer) return res.json({ checkoutUrl: priorSession.url });
        await paymentClient.checkout.sessions.expire(priorSession.id);
        pendingCheckout.status = 'cancelled';
        pendingCheckout.expiresAt = new Date().toISOString();
        saveDatabase(db);
        continue;
      }
      if (priorSession.status === 'complete') {
        const resolution = await resolveCompletedHostingCheckout(
          paymentClient,
          priorSession,
          pendingCheckout
        );
        saveDatabase(db);
        if (resolution === 'active') {
          const completedPlanName =
            db.hostingPlans.find((entry) => entry.id === pendingCheckout.planId)?.name ||
            'hosting';
          return res.json({
            alreadyActive: true,
            message: `You already have an active ${completedPlanName} plan.`,
          });
        }
        if (resolution === 'processing') {
          return res.status(409).json({
            error: 'Stripe confirms your payment is still processing. Please wait for confirmation before trying again.',
          });
        }
      } else {
        pendingCheckout.status = 'cancelled';
        pendingCheckout.expiresAt = new Date().toISOString();
        saveDatabase(db);
      }
    }

    try {
      const discountPerks = !hostingPromo && billingCycle === 'monthly' ? db.hostPerks.filter(
        (perk) =>
          perk.userId === identity.userId &&
          perk.type === 'discount' &&
          !perk.revokedAt &&
          !perk.startsAt &&
          (!perk.expiresAt || Date.parse(perk.expiresAt) > Date.now())
      ) : [];
      const couponDiscounts: Stripe.Checkout.SessionCreateParams.Discount[] = [];
      for (const perk of discountPerks) {
        if (!perk.stripeCouponId) {
          const coupon = await paymentClient.coupons.create({
            percent_off: perk.discountPercent,
            duration: 'repeating',
            duration_in_months: perk.monthsGranted,
            max_redemptions: 1,
            name: `Host perk ${perk.id}`,
          });
          perk.stripeCouponId = coupon.id;
        }
        couponDiscounts.push({ coupon: perk.stripeCouponId });
      }
      if (hostingPromo) {
        if (!hostingPromo.stripeCouponId) {
          const coupon = await paymentClient.coupons.create({
            percent_off: hostingPromo.discountPercent,
            duration: 'repeating',
            duration_in_months: hostingPromo.monthsGranted,
            name: `Organizer promo ${hostingPromo.code}`,
          });
          hostingPromo.stripeCouponId = coupon.id;
        }
        couponDiscounts.push({ coupon: hostingPromo.stripeCouponId });
      }
      const metadata = {
        purpose: 'hosting_subscription',
        userId: identity.userId,
        planId: accessPlan.id,
        purchasePlanId: plan.id,
        billingCycle,
        billingTermMonths: billingTermMonths ? String(billingTermMonths) : '',
        promoPurchaseTermMonths: billingCycle === 'promo' ? String(promoPurchaseTermMonths) : '',
        promoTermMonths: billingCycle === 'promo' ? String(promoTermMonths) : '',
        expiresAt: expiresAt || '',
        hostingPromoCodeId: hostingPromo?.id || '',
      };
      const checkout = await paymentClient.checkout.sessions.create({
        mode: billingCycle === 'monthly' ? 'subscription' : 'payment',
        customer_email: identity.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'cad',
              unit_amount: Math.round(price * 100),
              product_data: {
                name: billingCycle === 'promo'
                  ? `${plan.name} promo (${promoPurchaseTermMonths} months paid): ${accessPlan.name} for ${promoTermMonths} months`
                  : billingCycle === 'season'
                    ? `${plan.name} organizer hosting (${seasonTermMonths} months)`
                    : `${plan.name} organizer hosting (monthly)`,
              },
              ...(billingCycle === 'monthly' ? { recurring: { interval: 'month' as const } } : {}),
            },
          },
        ],
        metadata,
        ...(couponDiscounts.length > 0 ? { discounts: couponDiscounts } : {}),
        ...(billingCycle === 'monthly'
          ? { subscription_data: { metadata } }
          : {}),
        success_url: `${appBaseUrl()}/admin?hosting=success`,
        cancel_url: `${appBaseUrl()}/admin?hosting=cancelled`,
      });
      if (!checkout.url) throw new Error('Stripe did not return a hosting checkout URL.');
      db.hostingSubscriptions = db.hostingSubscriptions.filter(
        (subscription) =>
          !(
            subscription.userId === identity.userId &&
            subscription.planId === accessPlan.id &&
            subscription.billingCycle === billingCycle &&
            (billingCycle !== 'promo' || subscription.promoSourcePlanId === plan.id) &&
            subscription.status === 'pending'
          )
      );
      db.hostingSubscriptions.push({
        userId: identity.userId,
        planId: accessPlan.id,
        billingCycle,
        ...(billingTermMonths ? { billingTermMonths } : {}),
        ...(billingCycle === 'promo'
          ? { promoPurchaseTermMonths, promoSourcePlanId: plan.id }
          : {}),
        status: 'pending',
        stripeCheckoutSessionId: checkout.id,
        expiresAt,
        hostPerkIds: discountPerks.map((perk) => perk.id),
        hostingPromoCodeId: hostingPromo?.id,
      });
      if (hostProfile) hostProfile.hostingSafetyAcknowledgedAt = new Date().toISOString();
      saveDatabase(db);
      return res.json({ checkoutUrl: checkout.url });
    } catch (error) {
      const referenceId = randomBytes(6).toString('hex');
      const stripeError =
        typeof error === 'object' && error !== null
          ? error as { type?: unknown; code?: unknown; requestId?: unknown; message?: unknown }
          : undefined;
      const stripeType = typeof stripeError?.type === 'string' ? stripeError.type : '';
      const stripeCode = typeof stripeError?.code === 'string' ? stripeError.code : '';
      const stripeMessage =
        typeof stripeError?.message === 'string'
          ? stripeError.message
              .replace(/\b(?:sk|rk)_(?:test|live)_[A-Za-z0-9_*]+\b/g, '[redacted]')
              .replace(/\bwhsec_[A-Za-z0-9_*]+\b/g, '[redacted]')
              .split(identity.email)
              .join('[account email]')
          : '';
      const stripeRequestId =
        typeof stripeError?.requestId === 'string' ? stripeError.requestId : undefined;
      const isStripeAuthenticationError = stripeType === 'StripeAuthenticationError';
      const guidance = isStripeAuthenticationError
        ? 'Stripe rejected the server secret key. Set STRIPE_SECRET_KEY to a valid key from your Stripe Dashboard (test mode locally, live mode in production), then restart the server.'
        : stripeType === 'StripeInvalidRequestError'
          ? `Stripe rejected the checkout configuration${stripeCode ? ` (${stripeCode})` : ''}.`
          : stripeType === 'StripeConnectionError'
            ? 'The server could not connect to Stripe. Check network access and try again.'
            : stripeType === 'StripeRateLimitError'
              ? 'Stripe is temporarily rate-limiting checkout requests. Wait a moment and retry.'
              : stripeType
                ? 'Stripe could not create the checkout session. Contact support with the reference ID.'
                : 'The server could not finish setting up checkout. Contact support with the reference ID.';
      console.error(
        `Unable to create organizer checkout (reference ${referenceId}) for ${identity.userId}.`,
        {
          errorType: stripeType || (error instanceof Error ? error.name : 'UnknownError'),
          stripeCode: stripeCode || undefined,
          stripeRequestId,
          message: stripeMessage || (error instanceof Error ? error.message : 'Unknown checkout error.'),
        }
      );
      return res.status(isStripeAuthenticationError ? 503 : 502).json({
        error: isStripeAuthenticationError
          ? guidance
          : stripeMessage && stripeType
            ? `${guidance} ${stripeMessage}`
            : guidance,
        referenceId,
        ...(stripeRequestId ? { stripeRequestId } : {}),
      });
    }
  });

  app.get('/api/hosting/status', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Only organizer accounts can view hosting access.' });
    }
    res.json({
      hasActiveEntitlement: hasActiveHostingEntitlement(identity.userId),
      subscriptions: db.hostingSubscriptions.filter(
        (entry) =>
          entry.userId === identity.userId &&
          (entry.status === 'active' || entry.status === 'past_due')
      ),
    });
  });

  app.get('/api/hosting/setup/code-availability', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Only organizer accounts can check host-code availability.' });
    }
    const code = String(req.query.code || '');
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Host codes must contain exactly six numeric digits.' });
    }
    res.json({
      available: !db.hostProfiles.some(
        (profile) => profile.setupCode === code && profile.userId !== identity.userId
      ),
    });
  });

  app.post('/api/hosting/features/checkout', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Organizer access is required to buy a league perk.' });
    }
    const hostProfile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
    if (hostProfile?.status === 'paused' || hostProfile?.deactivatedAt) {
      return res.status(403).json({ error: 'Paused or deactivated organizer accounts cannot buy league perks.' });
    }
    const featureId = typeof req.body?.featureId === 'string' ? req.body.featureId.trim() : '';
    const leagueId = typeof req.body?.leagueId === 'string' ? req.body.leagueId.trim() : '';
    const feature = db.hostingFeatures?.find((entry) => entry.id === featureId);
    const league = db.leagues.find(
      (entry) => entry.id === leagueId && entry.ownerUserId === identity.userId
    );
    if (!feature || feature.id === 'link-your-league' ||
      !Number.isFinite(feature.standalonePriceCad) || Number(feature.standalonePriceCad) <= 0) {
      return res.status(404).json({ error: 'This standalone league perk is not currently offered.' });
    }
    if (!league) {
      return res.status(404).json({ error: 'Choose a league owned by your host account.' });
    }
    const planIncludesFeature =
      hasActiveHostingEntitlement(identity.userId) &&
      feature.planIds.includes(hostingPlanForUser(identity.userId));
    if (planIncludesFeature) {
      return res.json({ alreadyActive: true, message: `${feature.title} is included with your hosting plan.` });
    }
    const existing = db.hostingFeatureSubscriptions?.find((subscription) =>
      subscription.userId === identity.userId &&
      subscription.leagueId === league.id &&
      subscription.featureId === feature.id &&
      (subscription.status === 'active' || subscription.status === 'pending') &&
      (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now())
    );
    if (existing?.status === 'active') {
      return res.json({ alreadyActive: true, message: `${feature.title} is already active for this league.` });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    if (existing?.stripeCheckoutSessionId) {
      const previousSession = await paymentClient.checkout.sessions.retrieve(existing.stripeCheckoutSessionId);
      if (previousSession.status === 'open' && previousSession.url) {
        return res.json({ checkoutUrl: previousSession.url });
      }
      existing.status = 'cancelled';
    }
    try {
      const metadata = {
        purpose: 'hosting_feature_subscription',
        userId: identity.userId,
        leagueId: league.id,
        featureId: feature.id,
      };
      const checkout = await paymentClient.checkout.sessions.create({
        mode: 'subscription',
        customer_email: identity.email,
        line_items: [{
          quantity: 1,
          price_data: {
            currency: 'cad',
            unit_amount: Math.round(Number(feature.standalonePriceCad) * 100),
            recurring: { interval: 'month' },
            product_data: { name: `${feature.title} · ${league.name}` },
          },
        }],
        metadata,
        subscription_data: { metadata },
        success_url: `${appBaseUrl()}/admin?feature-perk=success`,
        cancel_url: `${appBaseUrl()}/admin?feature-perk=cancelled`,
      });
      if (!checkout.url) throw new Error('Stripe did not return a league perk checkout URL.');
      db.hostingFeatureSubscriptions = db.hostingFeatureSubscriptions || [];
      db.hostingFeatureSubscriptions.push({
        featureId: feature.id,
        leagueId: league.id,
        userId: identity.userId,
        status: 'pending',
        stripeCheckoutSessionId: checkout.id,
      });
      saveDatabase(db);
      return res.json({ checkoutUrl: checkout.url });
    } catch (error) {
      console.error(`Unable to start ${feature.id} checkout for league ${league.id}.`, error);
      return res.status(502).json({ error: 'Could not start perk checkout. Please try again.' });
    }
  });

  app.post('/api/hosting/league-links/checkout', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Organizer access is required to link a league website.' });
    }
    const offering = db.linkLeagueOffering;
    if (!offering?.active) {
      return res.status(409).json({ error: 'Link Your League is not currently available.' });
    }
    if (hasLinkLeagueFeatureAccess(identity.userId)) {
      return res.json({ alreadyActive: true, message: 'Link Your League is included with your Enterprise plan.' });
    }
    const hostingAccess = hasActiveHostingEntitlement(identity.userId);
    if (!hostingAccess && hasActiveLeagueLinkSubscription(identity.userId)) {
      return res.status(409).json({
        error: 'A Link Your League subscription is already active for this account.',
      });
    }
    const requestedLeagueId =
      typeof req.body?.leagueId === 'string' && req.body.leagueId.trim()
        ? req.body.leagueId.trim()
        : undefined;
    const ownedLeagues = db.leagues.filter((entry) => entry.ownerUserId === identity.userId);
    if (!hostingAccess && !requestedLeagueId && ownedLeagues.length > 0) {
      return res.status(409).json({
        error: 'Choose one of your existing leagues for the schedule-only subscription.',
      });
    }
    const league = requestedLeagueId
      ? db.leagues.find(
          (entry) => entry.id === requestedLeagueId && entry.ownerUserId === identity.userId
        )
      : undefined;
    if (requestedLeagueId && !league) {
      return res.status(404).json({ error: 'Choose a league owned by your host account.' });
    }
    if (hostingAccess && !league) {
      return res.status(400).json({ error: 'Choose the league that should receive Link Your League.' });
    }
    if (hostingAccess && league &&
      (!league.externalRegistrationUrl || !isValidPublicHttpUrl(league.externalRegistrationUrl))
    ) {
      return res.status(400).json({ error: 'Save a valid external registration website before checkout.' });
    }
    const activeLink = db.leagueLinkSubscriptions?.find((entry) => {
      if (entry.userId !== identity.userId) return false;
      if (league && entry.leagueId !== league.id) return false;
      if (!league && (hostingAccess || Boolean(entry.leagueId))) return false;
      if (entry.status !== 'active') return false;
      return !entry.currentPeriodEnd || Date.parse(entry.currentPeriodEnd) > Date.now();
    });
    if (activeLink) {
      return res.status(409).json({ error: 'Link Your League is already active for this account or league.' });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    const pending = db.leagueLinkSubscriptions?.find(
      (entry) =>
        entry.userId === identity.userId &&
        entry.leagueId === league?.id &&
        entry.status === 'pending'
    );
    if (pending?.stripeCheckoutSessionId) {
      const previousSession = await paymentClient.checkout.sessions.retrieve(pending.stripeCheckoutSessionId);
      if (previousSession.status === 'open' && previousSession.url) {
        return res.json({ checkoutUrl: previousSession.url });
      }
      pending.status = 'cancelled';
    }
    try {
      const metadata = {
        purpose: 'league_link_subscription',
        userId: identity.userId,
        ...(league ? { leagueId: league.id } : {}),
      };
      const checkout = await paymentClient.checkout.sessions.create({
        mode: 'subscription',
        customer_email: identity.email,
        line_items: [{
          quantity: 1,
          price_data: {
            currency: 'cad',
            unit_amount: Math.round(offering.priceCad * 100),
            recurring: { interval: 'month' },
            product_data: {
              name: league
                ? `${league.name} schedule page and registration link`
                : 'Link Your League schedule-only subscription',
            },
          },
        }],
        metadata,
        subscription_data: { metadata },
        success_url: `${appBaseUrl()}/admin?league-link=success`,
        cancel_url: `${appBaseUrl()}/admin?league-link=cancelled`,
      });
      if (!checkout.url) throw new Error('Stripe did not return a league-link checkout URL.');
      db.leagueLinkSubscriptions = db.leagueLinkSubscriptions || [];
      db.leagueLinkSubscriptions.push({
        ...(league ? { leagueId: league.id } : {}),
        userId: identity.userId,
        status: 'pending',
        stripeCheckoutSessionId: checkout.id,
      });
      saveDatabase(db);
      return res.json({ checkoutUrl: checkout.url });
    } catch (error) {
      console.error(
        `Unable to start Link Your League checkout for ${league?.id || identity.userId}.`,
        error
      );
      return res.status(502).json({ error: 'Could not start Link Your League checkout. Please try again.' });
    }
  });

  app.put('/api/hosting/league-links/:leagueId/schedule', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Organizer access is required to update a league schedule.' });
    }
    const league = db.leagues.find(
      (entry) => entry.id === req.params.leagueId && entry.ownerUserId === identity.userId
    );
    if (!league) return res.status(404).json({ error: 'Choose a league owned by your host account.' });
    if (!hasLinkLeagueAccess(identity.userId, league.id)) {
      return res.status(403).json({ error: 'Link Your League is not active for this league.' });
    }
    const fixtures = req.body?.fixtures;
    if (!Array.isArray(fixtures) || fixtures.length > 500) {
      return res.status(400).json({ error: 'Upload between 1 and 500 valid schedule fixtures.' });
    }
    if (fixtures.length === 0) {
      return res.status(400).json({ error: 'Add at least one fixture to the schedule.' });
    }
    const normalizedFixtures: Match[] = [];
    for (const [index, fixture] of fixtures.entries()) {
      if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) {
        return res.status(400).json({ error: `Fixture ${index + 1} must contain valid schedule details.` });
      }
      const homeTeamName = typeof fixture.homeTeamName === 'string' ? fixture.homeTeamName.trim() : '';
      const awayTeamName = typeof fixture.awayTeamName === 'string' ? fixture.awayTeamName.trim() : '';
      const fieldNumber = typeof fixture.fieldNumber === 'string' ? fixture.fieldNumber.trim() : '';
      const scheduledDate = typeof fixture.scheduledDate === 'string' ? fixture.scheduledDate.trim() : '';
      const scheduledTime = typeof fixture.scheduledTime === 'string' ? fixture.scheduledTime.trim() : '';
      const week = Number(fixture.week);
      const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)
        ? new Date(`${scheduledDate}T00:00:00.000Z`)
        : undefined;
      if (
        !homeTeamName ||
        homeTeamName.length > 100 ||
        !awayTeamName ||
        awayTeamName.length > 100 ||
        homeTeamName.toLowerCase() === awayTeamName.toLowerCase() ||
        !fieldNumber ||
        fieldNumber.length > 60 ||
        !parsedDate ||
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== scheduledDate ||
        parseScheduledMinutes(scheduledTime) === null ||
        !Number.isInteger(week) ||
        week < 1 ||
        week > 1000
      ) {
        return res.status(400).json({
          error: `Fixture ${index + 1} needs different team names, a valid date/time, a field, and a week from 1 to 1,000.`,
        });
      }
      normalizedFixtures.push({
        id: uid('m'),
        leagueId: league.id,
        week,
        stage: 'Regular',
        homeTeamId: '',
        awayTeamId: '',
        homeTeamName,
        awayTeamName,
        fieldNumber,
        scheduledDate,
        scheduledTime,
        status: 'Scheduled',
        homeScore: null,
        awayScore: null,
        events: [],
        loanAppearancePlayerIds: [],
      });
    }
    db.matches = [
      ...db.matches.filter(
        (match) => match.leagueId !== league.id || match.status !== 'Scheduled'
      ),
      ...normalizedFixtures,
    ];
    league.gameWeeks = Math.max(league.gameWeeks, ...normalizedFixtures.map((fixture) => fixture.week));
    league.totalWeeks = Math.max(league.totalWeeks, league.gameWeeks);
    saveDatabase(db);
    return res.json({ db });
  });

  app.post('/api/hosting/downgrade-to-starter', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Organizer access is required to schedule a plan downgrade.' });
    }
    const subscription = db.hostingSubscriptions.find((entry) =>
      entry.userId === identity.userId &&
      entry.status === 'active' &&
      entry.billingCycle === 'monthly' &&
      entry.stripeSubscriptionId &&
      (!entry.currentPeriodEnd || Date.parse(entry.currentPeriodEnd) > Date.now())
    );
    if (!subscription?.stripeSubscriptionId) {
      return res.status(409).json({ error: 'Only an active monthly hosting subscription can be scheduled for Starter.' });
    }
    if (subscription.planId === 'starter') {
      return res.status(409).json({ error: 'Your hosting plan is already Starter.' });
    }
    if (subscription.scheduledPlanId === 'starter' && subscription.stripeSubscriptionScheduleId) {
      return res.status(409).json({ error: 'A Starter downgrade is already scheduled for the end of this term.' });
    }
    const starterPlan = db.hostingPlans.find((plan) => plan.id === 'starter' && plan.active);
    if (!starterPlan || !Number.isFinite(starterPlan.monthlyPriceCad) || Number(starterPlan.monthlyPriceCad) <= 0) {
      return res.status(409).json({ error: 'The Starter monthly price is not configured.' });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    try {
      const stripeSubscription = await paymentClient.subscriptions.retrieve(subscription.stripeSubscriptionId);
      if (!['active', 'trialing'].includes(stripeSubscription.status)) {
        return res.status(409).json({ error: 'The Stripe subscription is not active and cannot be scheduled.' });
      }
      const item = stripeSubscription.items.data[0];
      if (stripeSubscription.items.data.length !== 1 || !item) {
        return res.status(409).json({ error: 'This subscription has multiple billing items. Contact platform support before changing it.' });
      }
      const periodEnd = item.current_period_end;
      if (!periodEnd || periodEnd <= Math.floor(Date.now() / 1000)) {
        return res.status(409).json({ error: 'Could not determine the current billing term end date.' });
      }
      const product = await paymentClient.products.create({
        name: `${starterPlan.name} organizer hosting`,
        metadata: { purpose: 'hosting_subscription', planId: starterPlan.id },
      });
      const starterPrice = await paymentClient.prices.create({
        product: product.id,
        currency: 'cad',
        unit_amount: Math.round(Number(starterPlan.monthlyPriceCad) * 100),
        recurring: { interval: 'month' },
        nickname: `${starterPlan.name} - monthly`,
      });
      const schedule = await paymentClient.subscriptionSchedules.create({
        from_subscription: stripeSubscription.id,
      });
      const currentPhase = schedule.phases[0];
      if (!currentPhase) throw new Error('Stripe returned no current subscription schedule phase.');
      await paymentClient.subscriptionSchedules.update(schedule.id, {
        end_behavior: 'release',
        phases: [
          {
            start_date: currentPhase.start_date,
            end_date: periodEnd,
            items: currentPhase.items.map((phaseItem) => ({
              price: typeof phaseItem.price === 'string' ? phaseItem.price : phaseItem.price.id,
              quantity: phaseItem.quantity || 1,
            })),
            proration_behavior: 'none',
          },
          {
            start_date: periodEnd,
            items: [{ price: starterPrice.id, quantity: 1 }],
            metadata: {
              purpose: 'hosting_subscription',
              userId: identity.userId,
              planId: 'starter',
              billingCycle: 'monthly',
              billingTermMonths: '1',
            },
            proration_behavior: 'none',
          },
        ],
      });
      subscription.scheduledPlanId = 'starter';
      subscription.scheduledPlanAt = new Date(periodEnd * 1000).toISOString();
      subscription.stripeSubscriptionScheduleId = schedule.id;
      subscription.cancelAtPeriodEnd = false;
      saveDatabase(db);
      return res.json({ db });
    } catch (error) {
      console.error(`Unable to schedule Starter downgrade for host ${identity.userId}.`, error);
      return res.status(502).json({ error: 'Could not schedule the Starter downgrade. Contact platform support if this continues.' });
    }
  });

  app.post('/api/hosting/setup', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Only organizer accounts can complete host setup.' });
    }
    if (
      !hasActiveHostingEntitlement(identity.userId) &&
      !hasScheduleOnlyAccess(identity.userId)
    ) {
      return res.status(402).json({
        error: 'An active hosting plan or Link Your League subscription is required before completing host setup.',
      });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Submit valid host setup details.' });
    }
    if (db.hostProfiles.some((profile) => profile.userId === identity.userId && profile.setupCompletedAt)) {
      return res.status(409).json({ error: 'One-time host setup is already complete.' });
    }

    const body = req.body as Record<string, unknown>;
    let setupCode = String(body.setupCode || '').trim();
    if (!setupCode && hasScheduleOnlyAccess(identity.userId)) {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const candidate = String(Math.floor(100000 + Math.random() * 900000));
        if (!db.hostProfiles.some((profile) => profile.setupCode === candidate)) {
          setupCode = candidate;
          break;
        }
      }
    }
    const adminName = String(body.adminName || '').trim();
    const leagueName = String(body.leagueName || '').trim();
    const organizationType = body.organizationType;
    const primarySport = body.primarySport;
    const defaultMode = body.defaultMode;
    if (!/^\d{6}$/.test(setupCode)) {
      return res.status(400).json({ error: 'Choose a six-digit numeric host code.' });
    }
    if (!adminName || adminName.length > 100) {
      return res.status(400).json({ error: 'Enter the Admin Name for this host account.' });
    }
    if (!leagueName || leagueName.length > 100) {
      return res.status(400).json({ error: 'Enter the League Name for this host account.' });
    }
    if (db.hostProfiles.some((profile) => profile.setupCode === setupCode && profile.userId !== identity.userId)) {
      return res.status(409).json({ error: 'That six-digit host code is already in use. Choose another.' });
    }
    if (!['school', 'business', 'personal'].includes(String(organizationType))) {
      return res.status(400).json({ error: 'Choose School, Business, or Personal as the organization type.' });
    }
    if (!['soccer', 'basketball', 'volleyball'].includes(String(primarySport))) {
      return res.status(400).json({ error: 'Choose Soccer, Basketball, or Volleyball as the primary sport.' });
    }
    if (!['league', 'tournament', 'pickup'].includes(String(defaultMode))) {
      return res.status(400).json({ error: 'Choose a valid default event format.' });
    }
    const textFields: Array<[string, unknown, number]> = [
      ['School name', body.schoolName, 120],
      ['District name', body.districtName, 120],
      ['Business name', body.businessName, 120],
      ['Facility name', body.facilityName, 120],
      ['Tax / HST number', body.taxHstNumber, 80],
      ['Organizer handle', body.organizerHandle, 80],
      ['City', body.city, 100],
    ];
    const invalidText = textFields.find(
      ([, value, maxLength]) =>
        value !== undefined && (typeof value !== 'string' || value.trim().length > maxLength)
    );
    if (invalidText) {
      return res.status(400).json({ error: `${invalidText[0]} must be a string of ${invalidText[2]} characters or fewer.` });
    }
    const boundedText = (value: unknown): string =>
      typeof value === 'string' ? value.trim() : '';
    const schoolName = boundedText(body.schoolName);
    const districtName = boundedText(body.districtName);
    const businessName = boundedText(body.businessName);
    const facilityName = boundedText(body.facilityName);
    const taxHstNumber = boundedText(body.taxHstNumber);
    const organizerHandle = boundedText(body.organizerHandle);
    const city = boundedText(body.city);
    if (
      (organizationType === 'school' && !schoolName) ||
      (organizationType === 'business' && !businessName) ||
      (organizationType === 'personal' && (!organizerHandle || !city))
    ) {
      return res.status(400).json({ error: 'Complete the verification details for your organization type.' });
    }

    const now = new Date().toISOString();
    const profile: HostSetupProfile = {
      userId: identity.userId,
      setupCode,
      adminName,
      leagueName,
      brandName: leagueName,
      organizationType: organizationType as HostSetupProfile['organizationType'],
      primarySport: primarySport as HostSetupProfile['primarySport'],
      defaultMode: defaultMode as HostSetupProfile['defaultMode'],
      ...(schoolName ? { schoolName } : {}),
      ...(districtName ? { districtName } : {}),
      ...(businessName ? { businessName } : {}),
      ...(facilityName ? { facilityName } : {}),
      ...(taxHstNumber ? { taxHstNumber } : {}),
      ...(organizerHandle ? { organizerHandle } : {}),
      ...(city ? { city } : {}),
      status: 'active',
      followUpRequired: false,
      setupCompletedAt: now,
      lastLoginAt: now,
    };
    const existing = db.hostProfiles.findIndex((entry) => entry.userId === identity.userId);
    if (existing >= 0) db.hostProfiles[existing] = { ...db.hostProfiles[existing], ...profile };
    else db.hostProfiles.push(profile);
    saveDatabase(db);
    res.json({ profile, db });
  });

  app.patch('/api/hosting/setup', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'host-admin') {
      return res.status(403).json({ error: 'Only organizer accounts can update host preferences.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Submit valid host preferences.' });
    }
    const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
    if (!profile?.setupCompletedAt) {
      return res.status(409).json({ error: 'Complete one-time host setup before editing preferences.' });
    }
    const { primarySport, defaultMode, brandName, logoUrl } = req.body as Record<string, unknown>;
    if (primarySport !== undefined && !['soccer', 'basketball', 'volleyball'].includes(String(primarySport))) {
      return res.status(400).json({ error: 'Choose a valid primary sport.' });
    }
    if (defaultMode !== undefined && !['league', 'tournament', 'pickup'].includes(String(defaultMode))) {
      return res.status(400).json({ error: 'Choose a valid default event format.' });
    }
    if (brandName !== undefined && (typeof brandName !== 'string' || brandName.trim().length > 100)) {
      return res.status(400).json({ error: 'Display name must be 100 characters or fewer.' });
    }
    if (logoUrl !== undefined && (typeof logoUrl !== 'string' || logoUrl.trim().length > 2048)) {
      return res.status(400).json({ error: 'Logo URL must be 2,048 characters or fewer.' });
    }
    if (typeof logoUrl === 'string' && logoUrl.trim() !== '' && !isValidPublicHttpUrl(logoUrl.trim())) {
      return res.status(400).json({ error: 'Enter a valid HTTP(S) logo URL.' });
    }
    if (primarySport !== undefined) profile.primarySport = primarySport as HostSetupProfile['primarySport'];
    if (defaultMode !== undefined) profile.defaultMode = defaultMode as HostSetupProfile['defaultMode'];
    if (brandName !== undefined) profile.brandName = String(brandName).trim();
    if (logoUrl !== undefined) profile.logoUrl = String(logoUrl).trim();
    saveDatabase(db);
    res.json({ profile, db });
  });

  app.get('/api/admin/hosts', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    try {
      const [rows] = await getMariaDbPool().execute<RowDataPacket[]>(
        `SELECT id, email, created_at AS createdAt
         FROM ball_out_users
         WHERE role = 'host-admin' AND email_verified_at IS NOT NULL
         ORDER BY created_at DESC`
      );
      const hosts = rows.map((row) => {
        const userId = String(row.id);
        const profile = db.hostProfiles.find((entry) => entry.userId === userId);
        const subscriptions = db.hostingSubscriptions
          .filter((entry) => entry.userId === userId)
          .sort((left, right) =>
            (right.currentPeriodEnd || right.expiresAt || '').localeCompare(
              left.currentPeriodEnd || left.expiresAt || ''
            )
          );
        const activeSubscription = subscriptions.find((entry) => {
          if (entry.status !== 'active') return false;
          if (entry.startsAt && Date.parse(entry.startsAt) > Date.now()) return false;
          const expiry = entry.expiresAt || entry.currentPeriodEnd;
          return !expiry || Date.parse(expiry) > Date.now();
        });
        const hasActivePass = db.hostPerks.some(
          (perk) =>
            perk.userId === userId &&
            perk.type === 'tier-pass' &&
            !perk.revokedAt &&
            (!perk.startsAt || Date.parse(perk.startsAt) <= Date.now()) &&
            Boolean(perk.expiresAt && Date.parse(perk.expiresAt) > Date.now())
        );
        const hasGracePeriod = Boolean(
          profile?.gracePeriodEndsAt && Date.parse(profile.gracePeriodEndsAt) > Date.now()
        );
        const latestVisibleSubscription = subscriptions.find((subscription) => {
          if (subscription.status === 'pending') return false;
          if (subscription.status !== 'active') return true;
          if (subscription.startsAt && Date.parse(subscription.startsAt) > Date.now()) return false;
          const expiry = subscription.expiresAt || subscription.currentPeriodEnd;
          return !expiry || Date.parse(expiry) > Date.now();
        });
        const paymentStatus = activeSubscription
          ? 'paid'
          : hasActivePass || hasGracePeriod
            ? 'complimentary'
            : latestVisibleSubscription?.status === 'past_due'
              ? 'past_due'
              : latestVisibleSubscription?.status === 'cancelled'
                  ? 'cancelled'
                  : 'unpaid';
        const leagues = db.leagues.filter((league) => league.ownerUserId === userId);
        const leagueIds = new Set(leagues.map((league) => league.id));
        const perks = db.hostPerks
          .filter((perk) => perk.userId === userId)
          .map((perk) => ({
            ...perk,
            monthsRemaining: perk.revokedAt
              ? 0
              : perk.type === 'tier-pass'
                ? Math.max(0, Math.ceil((Date.parse(perk.expiresAt || '') - Date.now()) / (30 * 24 * 60 * 60 * 1000)))
                : perk.startsAt && perk.expiresAt
                  ? Math.max(0, Math.ceil((Date.parse(perk.expiresAt) - Date.now()) / (30 * 24 * 60 * 60 * 1000)))
                  : perk.monthsGranted,
          }));
        return {
          userId,
          email: String(row.email),
          createdAt: row.createdAt,
          profile,
          activeSubscription: activeSubscription
            ? {
                planId: activeSubscription.planId,
                billingTermMonths: activeSubscription.billingTermMonths,
                promoPurchaseTermMonths: activeSubscription.promoPurchaseTermMonths,
                billingCycle: activeSubscription.billingCycle,
                currentPeriodEnd: activeSubscription.currentPeriodEnd,
                hasStripeSubscription: Boolean(activeSubscription.stripeSubscriptionId),
              }
            : undefined,
          perks,
          auditHistory: (db.superAdminAuditLog || [])
            .filter((entry) => entry.target === userId)
            .slice(-25)
            .reverse(),
          planTier: activeSubscription?.planId || (hasActivePass || hasGracePeriod ? hostingPlanForUser(userId) : 'none'),
          stripeStatus: activeSubscription?.status || latestVisibleSubscription?.status || 'not connected',
          paymentStatus,
          hasActiveEntitlement: hasActiveHostingEntitlement(userId),
          teamCount: db.teams.filter((team) => leagueIds.has(team.leagueId)).length,
          playerCount: db.players.filter((player) => leagueIds.has(player.leagueId)).length,
          eventCount: leagues.length,
          activeSports: [...new Set(leagues.map((league) => league.sport).filter(Boolean))],
          lastLoginAt: profile?.lastLoginAt,
          lastActivityAt: profile?.lastActivityAt,
        };
      });
      const organizationBreakdown = {
        business: hosts.filter((host) => host.profile?.organizationType === 'business').length,
        personal: hosts.filter((host) => host.profile?.organizationType === 'personal').length,
        school: hosts.filter((host) => host.profile?.organizationType === 'school').length,
      };
      res.json({
        hosts,
        plans: db.hostingPlans.filter((plan) => plan.active),
        metrics: {
          totalHosts: hosts.length,
          organizationBreakdown,
          activeEvents: db.leagues.filter((league) => league.status !== 'DRAFT' && league.status !== 'COMPLETED').length,
          onCallUsage: db.players.filter((player) => Boolean(player.onCallPartner) && !player.registrationCancelledAt).length,
        },
      });
    } catch (error) {
      console.error('Unable to load platform host accounts.', error);
      res.status(503).json({ error: 'Could not load host accounts right now.' });
    }
  });

  app.get('/api/admin/hosts/export.csv', async (_req, res) => {
    try {
      const csvValue = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const rows: unknown[][] = [[
      'record_type', 'user_id', 'email', 'admin_name', 'league_name', 'organization_type',
      'invite_code', 'tier', 'payment_status', 'status', 'perk_type', 'months_granted',
      'discount_percent', 'reason', 'granted_at', 'starts_at', 'expires_at',
      'revoked_at', 'granted_by_user_id', 'revoked_by_user_id', 'revocation_reason',
      ]];
      const [hostRows] = await getMariaDbPool().execute<RowDataPacket[]>(
      `SELECT id, email FROM ball_out_users
       WHERE role = 'host-admin' AND email_verified_at IS NOT NULL
       ORDER BY created_at DESC`
      );
      for (const hostRow of hostRows) {
      const userId = String(hostRow.id);
      const profile = db.hostProfiles.find((entry) => entry.userId === userId);
      const activeSubscription = db.hostingSubscriptions.find((entry) =>
        entry.userId === userId && entry.status === 'active' &&
        (!entry.startsAt || Date.parse(entry.startsAt) <= Date.now()) &&
        (!(entry.expiresAt || entry.currentPeriodEnd) ||
          Date.parse(entry.expiresAt || entry.currentPeriodEnd || '') > Date.now())
      );
      const hasActivePass = db.hostPerks.some((perk) =>
        perk.userId === userId && perk.type === 'tier-pass' && !perk.revokedAt &&
        Boolean(perk.expiresAt && Date.parse(perk.expiresAt) > Date.now())
      );
      const tier = activeSubscription?.planId || (hasActivePass ? hostingPlanForUser(userId) : 'none');
      const hostBase = [
        userId, hostRow.email, profile?.adminName, profile?.leagueName, profile?.organizationType,
        profile?.setupCode, tier, activeSubscription ? 'paid' : hasActivePass ? 'complimentary' : 'unpaid',
        profile?.status || 'active',
      ];
      rows.push(['host', ...hostBase, ...Array(11).fill('')]);
      for (const perk of db.hostPerks.filter((entry) => entry.userId === userId)) {
        rows.push([
          'perk', ...hostBase, perk.type, perk.monthsGranted, perk.discountPercent, perk.reason,
          perk.createdAt, perk.startsAt, perk.expiresAt, perk.revokedAt, perk.grantedByUserId,
          perk.revokedByUserId, perk.revocationReason,
        ]);
      }
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ball-out-host-directory-and-perks.csv"');
      res.send(rows.map((row) => row.map(csvValue).join(',')).join('\r\n'));
    } catch (error) {
      console.error('Unable to export host directory and perk history.', error);
      res.status(503).json({ error: 'Could not export host records right now.' });
    }
  });

  app.patch('/api/admin/hosts/:userId', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Submit valid host-management controls.' });
    }
    const userId = String(req.params.userId || '');
    const [hostRows] = await getMariaDbPool().execute<RowDataPacket[]>(
      `SELECT id FROM ball_out_users
       WHERE id = ? AND role = 'host-admin' AND email_verified_at IS NOT NULL
       LIMIT 1`,
      [userId]
    );
    if (hostRows.length === 0) return res.status(404).json({ error: 'Verified host account not found.' });
    if (req.body.paused !== undefined && typeof req.body.paused !== 'boolean') {
      return res.status(400).json({ error: 'Choose a valid pause state.' });
    }
    if (req.body.followUpRequired !== undefined && typeof req.body.followUpRequired !== 'boolean') {
      return res.status(400).json({ error: 'Choose a valid follow-up state.' });
    }
    const gracePeriodDays =
      req.body.gracePeriodDays === undefined ? undefined : Number(req.body.gracePeriodDays);
    if (
      gracePeriodDays !== undefined &&
      (!Number.isInteger(gracePeriodDays) || gracePeriodDays < 0 || gracePeriodDays > 365)
    ) {
      return res.status(400).json({ error: 'Grace periods must be between 0 and 365 days.' });
    }
    const code = req.body.code === undefined ? undefined : String(req.body.code || '').trim();
    if (code !== undefined && !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Host codes must contain exactly six numeric digits.' });
    }
    if (code !== undefined && db.hostProfiles.some(
      (entry) => entry.setupCode === code && entry.userId !== userId
    )) {
      return res.status(409).json({ error: 'That six-digit host code is already assigned.' });
    }
    let profile = db.hostProfiles.find((entry) => entry.userId === userId);
    if (!profile) {
      profile = { userId, status: 'active', followUpRequired: false };
      db.hostProfiles.push(profile);
    }
    if (profile.deactivatedAt && req.body.paused === false) {
      return res.status(409).json({ error: 'Deactivated host access cannot be resumed through this control.' });
    }
    if (req.body.paused !== undefined) profile.status = req.body.paused ? 'paused' : 'active';
    if (req.body.followUpRequired !== undefined) profile.followUpRequired = req.body.followUpRequired;
    if (gracePeriodDays !== undefined) {
      profile.gracePeriodEndsAt = gracePeriodDays === 0
        ? undefined
        : new Date(Date.now() + gracePeriodDays * 24 * 60 * 60 * 1000).toISOString();
    }
    if (code !== undefined) {
      profile.setupCode = code;
    }
    saveDatabase(db);
    res.json({ profile });
  });

  app.patch('/api/admin/hosts/:userId/plan', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    const userId = String(req.params.userId || '');
    const [hostRows] = await getMariaDbPool().execute<RowDataPacket[]>(
      `SELECT id FROM ball_out_users
       WHERE id = ? AND role = 'host-admin' AND email_verified_at IS NOT NULL
       LIMIT 1`,
      [userId]
    );
    if (hostRows.length === 0) return res.status(404).json({ error: 'Verified host account not found.' });
    if (db.hostProfiles.some((profile) => profile.userId === userId && profile.deactivatedAt)) {
      return res.status(409).json({ error: 'Deactivated host accounts cannot have their subscription changed.' });
    }
    if (db.hostProfiles.some((profile) => profile.userId === userId && profile.status === 'paused')) {
      return res.status(409).json({ error: 'Paused host accounts cannot have their subscription changed.' });
    }
    const planId = String(req.body?.planId || '');
    const plan = db.hostingPlans.find((entry) => entry.id === planId && entry.active);
    const termMonthsValue = Number(req.body?.termMonths);
    if (!plan || (termMonthsValue !== 4 && termMonthsValue !== 8 && termMonthsValue !== 12)) {
      return res.status(400).json({ error: 'Choose an active hosting plan and a 4-, 8-, or 12-month renewal term.' });
    }
    if (!Number.isFinite(plan.monthlyPriceCad) || Number(plan.monthlyPriceCad) <= 0) {
      return res.status(409).json({ error: 'The selected plan does not have a valid monthly price.' });
    }
    if (db.hostingSubscriptions.some((entry) => entry.userId === userId && entry.status === 'pending')) {
      return res.status(409).json({ error: 'This host has a pending checkout. Resolve it before changing the active plan.' });
    }
    const activeSubscriptions = db.hostingSubscriptions.filter((entry) => {
      if (entry.userId !== userId || entry.status !== 'active' || !entry.stripeSubscriptionId) return false;
      const expiry = entry.expiresAt || entry.currentPeriodEnd;
      return !expiry || Date.parse(expiry) > Date.now();
    });
    if (activeSubscriptions.length !== 1) {
      return res.status(409).json({
        error: activeSubscriptions.length === 0
          ? 'This host does not have an active Stripe subscription to change.'
          : 'This host has multiple active Stripe subscriptions. Resolve the subscriptions before changing a plan.',
      });
    }

    const currentSubscription = activeSubscriptions[0];
    if (!currentSubscription) {
      return res.status(409).json({ error: 'The active Stripe subscription could not be loaded.' });
    }
    const currentStripeSubscriptionId = currentSubscription.stripeSubscriptionId;
    if (!currentStripeSubscriptionId) {
      return res.status(409).json({ error: 'This host does not have a Stripe subscription ID to update.' });
    }
    if (
      currentSubscription.planId === plan.id &&
      currentSubscription.billingTermMonths === termMonthsValue
    ) {
      return res.status(409).json({ error: 'This host already has the selected plan and renewal term.' });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    try {
      const stripeSubscription = await paymentClient.subscriptions.retrieve(
        currentStripeSubscriptionId
      );
      if (!['active', 'trialing'].includes(stripeSubscription.status)) {
        return res.status(409).json({ error: 'The Stripe subscription is not active and cannot be changed.' });
      }
      if (stripeSubscription.items.data.length !== 1) {
        return res.status(409).json({ error: 'This subscription has multiple billing items. Contact platform support before changing it.' });
      }
      const existingItem = stripeSubscription.items.data[0];
      if (!existingItem) {
        return res.status(409).json({ error: 'The Stripe subscription has no billing item to update.' });
      }
      const termMonths = termMonthsValue as 4 | 8 | 12;
      const product = await paymentClient.products.create({
        name: `${plan.name} organizer hosting`,
        metadata: { purpose: 'hosting_subscription', planId: plan.id },
      });
      const price = await paymentClient.prices.create({
        product: product.id,
        currency: 'cad',
        unit_amount: Math.round(Number(plan.monthlyPriceCad) * termMonths * 100),
        recurring: { interval: 'month', interval_count: termMonths },
        nickname: `${plan.name} - ${termMonths} months`,
      });
      const updatedSubscription = await paymentClient.subscriptions.update(stripeSubscription.id, {
        items: [{ id: existingItem.id, price: price.id }],
        proration_behavior: 'always_invoice',
        payment_behavior: 'error_if_incomplete',
        metadata: {
          purpose: 'hosting_subscription',
          userId,
          planId: plan.id,
          billingCycle: 'monthly',
          billingTermMonths: String(termMonths),
        },
      });
      const periodEnd = updatedSubscription.items.data
        .map((item) => item.current_period_end)
        .filter((timestamp) => timestamp > 0)
        .sort((left, right) => left - right)[0];
      currentSubscription.planId = plan.id;
      currentSubscription.billingCycle = 'monthly';
      currentSubscription.billingTermMonths = termMonths;
      if (periodEnd) {
        currentSubscription.currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
        currentSubscription.expiresAt = currentSubscription.currentPeriodEnd;
      }
      db.superAdminAuditLog = db.superAdminAuditLog || [];
      db.superAdminAuditLog.push({
        id: uid('admin_audit'),
        adminUserId: identity.userId,
        adminEmail: identity.email,
        action: `Changed hosting plan to ${plan.name} with a ${termMonths}-month auto-renewing term.`,
        target: userId,
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return res.json({
        subscription: {
          planId: currentSubscription.planId,
          billingTermMonths: currentSubscription.billingTermMonths,
          currentPeriodEnd: currentSubscription.currentPeriodEnd,
        },
      });
    } catch (error) {
      console.error(`Unable to change hosting subscription for host ${userId}.`, error);
      return res.status(502).json({
        error: error instanceof Error
          ? `Stripe could not update this plan. ${error.message}`
          : 'Stripe could not update this plan. No plan changes were saved.',
      });
    }
  });

  app.delete('/api/admin/hosts/:userId', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    const userId = String(req.params.userId || '');
    const [hostRows] = await getMariaDbPool().execute<RowDataPacket[]>(
      `SELECT id, email FROM ball_out_users
       WHERE id = ? AND role = 'host-admin' AND email_verified_at IS NOT NULL
       LIMIT 1`,
      [userId]
    );
    if (hostRows.length === 0) return res.status(404).json({ error: 'Verified host account not found.' });

    const now = new Date().toISOString();
    let profile = db.hostProfiles.find((entry) => entry.userId === userId);
    if (!profile) {
      profile = { userId, status: 'paused', followUpRequired: false, deactivatedAt: now };
      db.hostProfiles.push(profile);
    } else {
      profile.status = 'paused';
      profile.deactivatedAt = now;
    }
    saveDatabase(db);

    const paymentRecords = db.hostingSubscriptions.filter(
      (entry) => entry.userId === userId && entry.status !== 'cancelled'
    );
    const needsStripe = paymentRecords.some(
      (entry) =>
        Boolean(entry.stripeSubscriptionId) ||
        (entry.status === 'pending' && Boolean(entry.stripeCheckoutSessionId))
    );
    const paymentClient = needsStripe ? requireStripe(res) : undefined;
    if (needsStripe && !paymentClient) return;

    try {
      for (const subscription of paymentRecords) {
        let stripeSubscriptionId = subscription.stripeSubscriptionId;
        if (subscription.status === 'pending' && subscription.stripeCheckoutSessionId && paymentClient) {
          const session = await paymentClient.checkout.sessions.retrieve(subscription.stripeCheckoutSessionId);
          if (session.status === 'open') {
            await paymentClient.checkout.sessions.expire(session.id);
          } else if (session.status === 'complete' && session.subscription) {
            stripeSubscriptionId =
              typeof session.subscription === 'string'
                ? session.subscription
                : session.subscription.id;
            subscription.stripeSubscriptionId = stripeSubscriptionId;
          }
        }
        if (stripeSubscriptionId && paymentClient) {
          const stripeSubscription = await paymentClient.subscriptions.retrieve(stripeSubscriptionId);
          if (stripeSubscription.status !== 'canceled') {
            await paymentClient.subscriptions.cancel(stripeSubscriptionId, {
              invoice_now: false,
              prorate: false,
            });
          }
        }
        subscription.status = 'cancelled';
        subscription.expiresAt = now;
        saveDatabase(db);
      }
    } catch (error) {
      console.error(`Unable to cancel all Stripe billing for host ${userId}.`, error);
      return res.status(502).json({
        error: 'Stripe could not cancel all billing records. Host event access is paused and some subscriptions may already be canceled. Verify billing and retry.',
      });
    }

    try {
      for (const perk of db.hostPerks.filter((entry) => entry.userId === userId && !entry.revokedAt)) {
        perk.revokedAt = now;
        perk.revokedByUserId = identity.userId;
        perk.revocationReason = 'Host access deactivated by platform owner';
      }
      db.superAdminAuditLog = db.superAdminAuditLog || [];
      db.superAdminAuditLog.push({
        id: uid('admin_audit'),
        adminUserId: identity.userId,
        adminEmail: identity.email,
        action: 'Deactivated host access, canceled hosting billing, and preserved hosted records.',
        target: userId,
        createdAt: now,
      });
      saveDatabase(db);
      const [updateResult] = await getMariaDbPool().execute<ResultSetHeader>(
        `UPDATE ball_out_users SET role = 'user' WHERE id = ? AND role = 'host-admin'`,
        [userId]
      );
      if (updateResult.affectedRows === 0) {
        return res.status(409).json({ error: 'The host account changed before deactivation could finish. Refresh the host directory.' });
      }
      await getMariaDbPool().execute(
        'DELETE FROM ball_out_auth_sessions WHERE user_id = ?',
        [userId]
      );
      return res.json({ ok: true });
    } catch (error) {
      console.error(`Unable to deactivate host account ${userId}.`, error);
      return res.status(503).json({
        error: 'Billing was canceled and host access is paused, but account finalization failed. Refresh the host directory, retry, or contact platform support.',
      });
    }
  });

  app.post('/api/admin/hosts/:userId/perks', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    const userId = String(req.params.userId || '');
    const [hostRows] = await getMariaDbPool().execute<RowDataPacket[]>(
      `SELECT id FROM ball_out_users
       WHERE id = ? AND role = 'host-admin' AND email_verified_at IS NOT NULL
       LIMIT 1`,
      [userId]
    );
    if (hostRows.length === 0) return res.status(404).json({ error: 'Verified host account not found.' });
    const type = req.body?.type;
    const months = Number(req.body?.months);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const discountPercent = Number(req.body?.discountPercent);
    if (reason.length === 0 || reason.length > 250) {
      return res.status(400).json({ error: 'Add a reason note of 1 to 250 characters.' });
    }
    if (type === 'tier-pass') {
      if (months !== 1 && months !== 4) return res.status(400).json({ error: 'Choose a one-month or four-month tier pass.' });
      const now = new Date();
      const activePassEnd = db.hostPerks
        .filter(
          (perk) =>
            perk.userId === userId &&
            perk.type === 'tier-pass' &&
            !perk.revokedAt &&
            Boolean(perk.expiresAt && Date.parse(perk.expiresAt) > now.getTime())
        )
        .map((perk) => Date.parse(perk.expiresAt || ''))
        .filter(Number.isFinite)
        .reduce((latest, expiry) => Math.max(latest, expiry), now.getTime());
      const startsAt = new Date(activePassEnd);
      const endsAt = new Date(startsAt);
      endsAt.setUTCMonth(endsAt.getUTCMonth() + months);
      const perk: HostPerk = {
        id: uid('host_perk'),
        userId,
        type,
        monthsGranted: months,
        reason,
        createdAt: now.toISOString(),
        grantedByUserId: identity.userId,
        startsAt: startsAt.toISOString(),
        expiresAt: endsAt.toISOString(),
      };
      db.hostPerks.push(perk);
      saveDatabase(db);
      return res.status(201).json({ perk });
    }
    if (type !== 'discount' || !Number.isInteger(months) || months < 1 || months > 120 ||
      !Number.isFinite(discountPercent) || discountPercent <= 0 || discountPercent > 100) {
      return res.status(400).json({ error: 'Discounts require a 1–100% reduction for 1–120 months.' });
    }
    const perk: HostPerk = {
      id: uid('host_perk'),
      userId,
      type: 'discount',
      monthsGranted: months,
      discountPercent,
      reason,
      createdAt: new Date().toISOString(),
      grantedByUserId: identity.userId,
    };
    db.hostPerks.push(perk);
    saveDatabase(db);
    res.status(201).json({ perk });
  });

  app.delete('/api/admin/hosts/:userId/perks/:perkId', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Platform-owner access is required.' });
    }
    const perk = db.hostPerks.find(
      (entry) => entry.userId === req.params.userId && entry.id === req.params.perkId
    );
    if (!perk) return res.status(404).json({ error: 'Host perk not found.' });
    if (!perk.revokedAt) {
      perk.revokedAt = new Date().toISOString();
      perk.revokedByUserId = identity.userId;
      perk.revocationReason = 'Revoked by Super-Admin';
    }
    saveDatabase(db);
    res.json({ perk });
  });

  app.post(
    '/api/leagues/:id/invite-code',
    async (req, res, next) => {
      const identity = await verifiedIdentity(req, res);
      if (!identity) return;
      if (identity.role === 'admin') {
        return requireSuperAdminSession(req, res, next);
      }
      next();
    },
    async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'Competition not found.' });
    const isHost = league.ownerUserId === identity.userId;
    if (identity.role !== 'admin' && (!isHost || identity.role !== 'host-admin')) {
      return res.status(403).json({ error: 'Only this competition host or the platform owner can create an invite code.' });
    }
    const inviteAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from(
      { length: 6 },
      () => inviteAlphabet[randomInt(inviteAlphabet.length)]
    ).join('');
    league.visibility = 'private';
    league.inviteCodeHash = hashAuthValue(code);
    saveDatabase(db);
    res.json({ code, leagueId: league.id });
    }
  );

  app.post('/api/leagues/:id/invite-access', async (req, res) => {
    const retryAfter = consumePrivateInviteAttempt(req);
    if (retryAfter > 0) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'Too many invite attempts. Try again shortly.' });
    }
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    if (!league || league.visibility !== 'private' || !league.inviteCodeHash) {
      return res.status(404).json({ error: 'Private competition not found or invite access is not configured.' });
    }
    const submittedCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!/^[A-Z0-9]{6}$/.test(submittedCode)) {
      return res.status(400).json({ error: 'Enter a valid invite code.' });
    }
    const expectedHash = Buffer.from(league.inviteCodeHash, 'hex');
    const submittedHash = Buffer.from(hashAuthValue(submittedCode), 'hex');
    if (expectedHash.length !== submittedHash.length || !timingSafeEqual(expectedHash, submittedHash)) {
      return res.status(403).json({ error: 'That invite code is not valid for this competition.' });
    }
    const accessToken = randomBytes(32).toString('base64url');
    try {
      await getMariaDbPool().execute(
        `INSERT INTO ball_out_private_league_access (token_hash, league_id, expires_at)
         VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
        [hashAuthValue(accessToken), league.id]
      );
      res.json({ accessToken, leagueId: league.id, expiresInDays: 7 });
    } catch (error) {
      console.error(`Unable to grant private invite access for league ${league.id}.`, error);
      res.status(503).json({ error: 'Could not grant private competition access. Try again.' });
    }
  });

  app.post('/api/private-leagues/invite-access', async (req, res) => {
    const retryAfter = consumePrivateInviteAttempt(req);
    if (retryAfter > 0) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'Too many invite attempts. Try again shortly.' });
    }
    const submittedCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    if (!/^[A-Z0-9]{6}$/.test(submittedCode)) {
      return res.status(400).json({ error: 'Enter a valid invite code.' });
    }
    const submittedHash = Buffer.from(hashAuthValue(submittedCode), 'hex');
    const league = db.leagues.find((entry) => {
      if (entry.visibility !== 'private' || !entry.inviteCodeHash) return false;
      const expectedHash = Buffer.from(entry.inviteCodeHash, 'hex');
      return expectedHash.length === submittedHash.length && timingSafeEqual(expectedHash, submittedHash);
    });
    if (!league) {
      return res.status(403).json({ error: 'That invite code is not valid for a private competition.' });
    }
    const accessToken = randomBytes(32).toString('base64url');
    try {
      await getMariaDbPool().execute(
        `INSERT INTO ball_out_private_league_access (token_hash, league_id, expires_at)
         VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
        [hashAuthValue(accessToken), league.id]
      );
      res.json({ accessToken, leagueId: league.id, expiresInDays: 7 });
    } catch (error) {
      console.error(`Unable to grant private invite access for league ${league.id}.`, error);
      res.status(503).json({ error: 'Could not grant private competition access. Try again.' });
    }
  });

  app.get('/api/state', async (req, res) => {
    if (pruneExpiredCommunityPosts()) saveDatabase(db);
    const identity = await optionalIdentity(req);
    const visibleLeagueIds = await visibleLeagueIdsForRequest(req, identity);
    res.json(scopeLeagueDatabase(db, visibleLeagueIds, identity));
  });

  app.get('/api/open-roster-board', async (req, res) => {
    const identity = await optionalIdentity(req);
    const visibleLeagueIds = await visibleLeagueIdsForRequest(req, identity);
    const openings: PublicRosterOpening[] = (db.rosterOpenings || [])
      .filter((opening) => opening.status === 'Open')
      .flatMap((opening) => {
        const league = db.leagues.find((entry) => entry.id === opening.leagueId);
        if (
          !league ||
          (league.visibility === 'private' &&
            !league.allowPublicFreeAgentApplications &&
            !visibleLeagueIds.has(league.id))
        ) {
          return [];
        }
        const pending = db.teamInvites.filter(
          (invite) =>
            invite.rosterOpeningId === opening.id &&
            (invite.source === 'open-roster' ||
              invite.source === 'open-roster-application') &&
            (invite.status === 'Pending' || invite.status === 'Payment Pending')
        ).length;
        const joined = opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0);
        if (joined + pending >= Math.max(1, opening.playersNeeded ?? 1)) return [];
        const { replacementPlayerId: _replacementPlayerId, ...publicOpening } = opening;
        return [{
          opening: publicOpening,
          league: {
            id: league.id,
            name: league.name,
            city: league.city,
            region: league.region,
            division: league.division,
            visibility: league.visibility || 'public',
          },
        }];
      });
    res.json({ openings });
  });

  app.get('/api/sub-board', async (req, res) => {
    const identity = await optionalIdentity(req);
    const identityPlayerIds = new Set(
      identity
        ? db.players
            .filter(
              (player) =>
                player.email.trim().toLowerCase() === identity.email.trim().toLowerCase() &&
                !player.registrationCancelledAt
            )
            .map((player) => player.id)
        : []
    );
    const accountHash = identity ? hashAuthValue(identity.userId) : '';
    const requests: SubBoardEntry[] = db.subRequests.flatMap((sub) => {
      const league = db.leagues.find((entry) => entry.id === sub.leagueId);
      if (
        !league ||
        league.allowCrossLeagueSubs !== true ||
        sub.visibility !== 'open-network'
      ) {
        return [];
      }
      const team = db.teams.find((entry) => entry.id === sub.teamId);
      const isCaptain = Boolean(team && identityPlayerIds.has(team.captainId));
      const isOwner = Boolean(identity && league.ownerUserId === identity.userId);
      const ownApplication = sub.applications?.find(
        (application) =>
          application.accountHash === accountHash ||
          identityPlayerIds.has(application.playerId)
      );
      if (
        sub.status !== 'Open' &&
        !(ownApplication?.status === 'Accepted' && sub.claimedByAccountHash === accountHash)
      ) {
        return [];
      }
      const canReviewApplications = isCaptain || isOwner || identity?.role === 'admin';
      const visibleApplications = canReviewApplications
        ? sub.applications
        : ownApplication
          ? [ownApplication]
          : [];
      return [{
        ...sub,
        fieldLocation: '',
        applications: visibleApplications?.map(
          ({ accountHash: _accountHash, ...application }) => application
        ),
        claimedByName:
          sub.claimedByAccountHash === accountHash ? sub.claimedByName : undefined,
        claimedByPlayerId:
          sub.claimedByAccountHash === accountHash ? sub.claimedByPlayerId : undefined,
        claimedByAccountHash: undefined,
        myApplicationStatus: ownApplication?.status,
        matchdayPassAvailable:
          ownApplication?.status === 'Accepted' &&
          sub.claimedByAccountHash === accountHash,
        leagueName: league.name,
        isCaptain,
      }];
    });
    res.json({ requests });
  });

  app.post(
    '/api/hosting/league-images',
    async (req, res, next) => {
      const identity = await verifiedIdentity(req, res);
      if (!identity) return;
      if (identity.role !== 'host-admin') {
        return res.status(403).json({ error: 'Organizer access is required.' });
      }
      if (!hasActiveHostingEntitlement(identity.userId)) {
        return res.status(402).json({ error: 'Active hosting access is required.' });
      }
      next();
    },
    express.raw({
      type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'],
      limit: '5mb',
    }),
    async (req, res) => {
      const mimeType = (req.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const file = req.body;
      if (!Buffer.isBuffer(file) || file.length === 0) {
        return res.status(400).json({ error: 'Choose a JPEG, PNG, WebP, GIF, AVIF, or BMP image to upload.' });
      }
      const extension = getImageFileExtension(mimeType, file);
      if (!extension) {
        return res.status(400).json({ error: 'The uploaded file is not a valid supported image.' });
      }
      try {
        const imageUrl = await saveImageUpload(leagueImageDirectory, file, extension);
        res.status(201).json({ imageUrl });
      } catch (error) {
        console.error('Unable to save uploaded host image.', error);
        return res.status(500).json({ error: 'Could not save the image. Please try again.' });
      }
    }
  );

  app.post(
    '/api/admin/league-images',
    async (req, res, next) => {
      const identity = await verifiedIdentity(req, res);
      if (!identity) return;
      if (identity.role !== 'admin') {
        return res.status(403).json({ error: 'Administrator access is required.' });
      }
      next();
    },
    express.raw({
      type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'],
      limit: '5mb',
    }),
    async (req, res) => {
      const mimeType = (req.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const file = req.body;
      if (!Buffer.isBuffer(file) || file.length === 0) {
        return res.status(400).json({ error: 'Choose a JPEG, PNG, WebP, GIF, AVIF, or BMP image to upload.' });
      }

      const extension = getImageFileExtension(mimeType, file);
      if (!extension) {
        return res.status(400).json({ error: 'The uploaded file is not a valid supported image.' });
      }

      try {
        const imageUrl = await saveImageUpload(leagueImageDirectory, file, extension);
        res.status(201).json({ imageUrl });
      } catch (error) {
        console.error('Unable to save uploaded league image.', error);
        return res.status(500).json({ error: 'Could not save the image. Please try again.' });
      }
    }
  );

  app.post(
    '/api/admin/waiver-documents',
    async (req, res, next) => {
      const identity = await verifiedIdentity(req, res);
      if (!identity) return;
      if (identity.role !== 'admin') {
        return res.status(403).json({ error: 'Administrator access is required.' });
      }
      next();
    },
    express.raw({ type: 'application/pdf', limit: '10mb' }),
    async (req, res) => {
      const file = req.body;
      if (!Buffer.isBuffer(file) || file.length === 0) {
        return res.status(400).json({ error: 'Choose a PDF waiver document to upload.' });
      }
      if (!isValidPdfDocument(file)) {
        return res.status(400).json({ error: 'The uploaded file is not a valid PDF document.' });
      }
      try {
        const documentUrl = await saveWaiverUpload(leagueImageDirectory, file);
        return res.status(201).json({ documentUrl });
      } catch (error) {
        console.error('Unable to save the uploaded waiver document.', error);
        return res.status(500).json({ error: 'Could not save the waiver document. Please try again.' });
      }
    }
  );

  app.post(
    '/api/community/images',
    async (req, res, next) => {
      const identity = await verifiedIdentity(req, res);
      if (!identity) return;
      if (db.communityPostingMode === 'admin-only' && identity.role !== 'admin') {
        return res.status(403).json({ error: 'Only an administrator can post to the Community right now.' });
      }
      next();
    },
    express.raw({
      type: Object.keys(IMAGE_FILE_EXTENSIONS),
      limit: '5mb',
    }),
    async (req, res) => {
      const mimeType = (req.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const file = req.body;
      if (!Buffer.isBuffer(file) || file.length === 0) {
        return res.status(400).json({ error: 'Choose a JPEG, PNG, WebP, GIF, AVIF, or BMP image to upload.' });
      }
      const extension = getImageFileExtension(mimeType, file);
      if (!extension) {
        return res.status(400).json({ error: 'The uploaded file is not a valid supported image.' });
      }
      try {
        const imageUrl = await saveImageUpload(leagueImageDirectory, file, extension);
        res.status(201).json({ imageUrl });
      } catch (error) {
        console.error('Unable to save uploaded community image.', error);
        return res.status(500).json({ error: 'Could not save the image. Please try again.' });
      }
    }
  );

  app.patch('/api/admin/community/retention', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    const { retentionDays, postingMode } = req.body as {
      retentionDays?: unknown;
      postingMode?: unknown;
    };
    if (retentionDays !== 0 && retentionDays !== 7 && retentionDays !== 14) {
      return res.status(400).json({ error: 'Choose Never, 1 week, or 2 weeks.' });
    }
    if (
      postingMode !== undefined &&
      postingMode !== 'everyone' &&
      postingMode !== 'admin-only'
    ) {
      return res.status(400).json({ error: 'Choose whether everyone or administrators can post.' });
    }

    db.communityRetentionDays = retentionDays;
    if (postingMode !== undefined) {
      db.communityPostingMode = postingMode;
    }
    pruneExpiredCommunityPosts();
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/admin/community/reset', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    db.newsPosts = [];
    saveDatabase(db);
    res.json(db);
  });

  // Update Visual Site & Brand Customizer
  app.patch('/api/brand', requireSuperAdminSession, async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    const { waiverDocumentUrl, waiverDocumentName } = req.body as {
      waiverDocumentUrl?: unknown;
      waiverDocumentName?: unknown;
    };
    if (
      waiverDocumentUrl !== undefined &&
      waiverDocumentUrl !== '' &&
      (typeof waiverDocumentUrl !== 'string' || !isValidWaiverDocumentUrl(waiverDocumentUrl))
    ) {
      return res.status(400).json({ error: 'Choose a waiver document uploaded by an administrator.' });
    }
    if (
      waiverDocumentName !== undefined &&
      (typeof waiverDocumentName !== 'string' || waiverDocumentName.length > 120)
    ) {
      return res.status(400).json({ error: 'Waiver document name must be 120 characters or fewer.' });
    }
    if (
      req.body?.bannerAudience !== undefined &&
      !['everyone', 'hosts', 'players'].includes(req.body.bannerAudience)
    ) {
      return res.status(400).json({ error: 'Choose a valid announcement audience.' });
    }
    if (
      req.body?.supportEmail !== undefined &&
      (typeof req.body.supportEmail !== 'string' ||
        !isValidPublicContactEmail(req.body.supportEmail.trim()))
    ) {
      return res.status(400).json({ error: 'Enter a valid platform support email address.' });
    }

    const { whatAreWeCopy } = req.body || {};
    if (whatAreWeCopy !== undefined) {
      if (
        !whatAreWeCopy ||
        typeof whatAreWeCopy !== 'object' ||
        Array.isArray(whatAreWeCopy) ||
        Object.keys(whatAreWeCopy).some((key) => !(key in DEFAULT_WHAT_ARE_WE_COPY)) ||
        Object.entries(whatAreWeCopy).some(
          ([key, value]) =>
            !(key in DEFAULT_WHAT_ARE_WE_COPY) ||
            typeof value !== 'string' ||
            value.length > 2000
        )
      ) {
        return res.status(400).json({ error: 'What Are We copy must contain only known text fields up to 2,000 characters.' });
      }
      db.brand.whatAreWeCopy = Object.fromEntries(
        Object.entries(DEFAULT_WHAT_ARE_WE_COPY).map(([key, fallback]) => [
          key,
          typeof whatAreWeCopy[key] === 'string' ? whatAreWeCopy[key].trim() : fallback,
        ])
      );
    }
    const brandUpdates = { ...req.body };
    delete brandUpdates.whatAreWeCopy;
    if (typeof brandUpdates.supportEmail === 'string') {
      brandUpdates.supportEmail = brandUpdates.supportEmail.trim();
    }
    Object.assign(db.brand, brandUpdates);
    saveDatabase(db);
    res.json(db);
  });

  // Cities Manager
  app.post('/api/cities', (req, res) => {
    const { name } = req.body as { name: string };
    const clean = name?.trim();
    if (!clean) return res.status(400).json({ error: 'City name required' });
    if (!db.cities.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      db.cities.push(clean);
      saveDatabase(db);
    }
    res.json(db);
  });

  app.patch('/api/cities', (req, res) => {
    const { oldName, newName } = req.body as { oldName: string; newName: string };
    const clean = newName?.trim();
    if (!oldName || !clean) return res.status(400).json({ error: 'Old and new city names required' });
    db.cities = db.cities.map((c) => (c === oldName ? clean : c));
    db.venues.forEach((v) => {
      if (v.city === oldName) v.city = clean;
    });
    db.leagues.forEach((l) => {
      if (l.city === oldName) {
        l.city = clean;
        const ven = db.venues.find((v) => v.id === l.venueId);
        if (ven) l.locationName = `${clean} · ${ven.name}`;
      }
    });
    saveDatabase(db);
    res.json(db);
  });

  app.delete('/api/cities/:name', (req, res) => {
    const target = decodeURIComponent(req.params.name);
    db.cities = db.cities.filter((c) => c !== target);
    saveDatabase(db);
    res.json(db);
  });

  // Venues
  app.post('/api/venues', (req, res) => {
    const { id, city, name, address, neighborhood, indoorOutdoor, surface, fields, mapsUrl } =
      req.body as Partial<Venue>;
    if (!name || !address) {
      return res.status(400).json({ error: 'Venue name and address are required' });
    }
    const cleanCity = city?.trim() || db.cities[0] || 'Toronto';
    if (!db.cities.some((c) => c.toLowerCase() === cleanCity.toLowerCase())) {
      db.cities.push(cleanCity);
    }
    if (id) {
      const existing = db.venues.find((v) => v.id === id);
      if (existing) {
        Object.assign(existing, {
          city: cleanCity,
          name,
          address,
          neighborhood: neighborhood || existing.neighborhood,
          indoorOutdoor: indoorOutdoor || existing.indoorOutdoor || 'Outdoor Turf',
          surface: surface || existing.surface,
          fields: fields && fields.length > 0 ? fields : existing.fields,
          mapsUrl: mapsUrl || existing.mapsUrl,
        });
        saveDatabase(db);
        return res.json(db);
      }
    }
    db.venues.push({
      id: uid('ven'),
      city: cleanCity,
      name,
      address,
      neighborhood: neighborhood || cleanCity,
      indoorOutdoor: indoorOutdoor || 'Outdoor Turf',
      surface: surface || 'Synthetic Turf',
      fields: fields && fields.length > 0 ? fields : ['Turf 1'],
      mapsUrl: mapsUrl || `https://maps.google.com/?q=${encodeURIComponent(address)}`,
    });
    saveDatabase(db);
    res.json(db);
  });

  app.patch('/api/venues/:id', (req, res) => {
    const venue = db.venues.find((v) => v.id === req.params.id);
    if (!venue) return res.status(404).json({ error: 'Venue not found' });
    const body = req.body as Partial<Venue>;
    if (body.city && !db.cities.some((c) => c.toLowerCase() === body.city!.trim().toLowerCase())) {
      db.cities.push(body.city.trim());
    }
    Object.assign(venue, body);
    if (body.address && !body.mapsUrl) {
      venue.mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(body.address)}`;
    }
    db.leagues.forEach((l) => {
      if (l.venueId === venue.id) {
        l.city = venue.city;
        l.locationName = `${venue.city} · ${venue.name}`;
      }
    });
    saveDatabase(db);
    res.json(db);
  });

  app.delete('/api/venues/:id', (req, res) => {
    db.venues = db.venues.filter((v) => v.id !== req.params.id);
    saveDatabase(db);
    res.json(db);
  });

  // Create League or Monthly Tournament (Requires manual venue name typing — no pre-loaded defaults)
  app.post('/api/leagues', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const scheduleOnlyAccess =
      identity.role === 'host-admin' && hasScheduleOnlyAccess(identity.userId);
    if (
      identity.role === 'host-admin' &&
      !hasActiveHostingEntitlement(identity.userId) &&
      !scheduleOnlyAccess
    ) {
      return res.status(402).json({ error: 'Active hosting subscription or Super-Admin pass required to run live events.' });
    }
    if (
      identity.role === 'host-admin' &&
      !scheduleOnlyAccess &&
      !hostingFeatureEnabled(identity.userId, 'events')
    ) {
      return res.status(403).json({ error: 'Event creation is not included in your hosting plan.' });
    }
    if (
      scheduleOnlyAccess &&
      (db.leagues.some((league) => league.ownerUserId === identity.userId) ||
        !db.leagueLinkSubscriptions?.some(
          (subscription) =>
            subscription.userId === identity.userId &&
            !subscription.leagueId &&
            subscription.status === 'active' &&
            (!subscription.currentPeriodEnd ||
              Date.parse(subscription.currentPeriodEnd) > Date.now())
        ))
    ) {
      return res.status(409).json({
        error: 'A standalone Link Your League subscription can create one schedule-only league page.',
      });
    }
    if (identity.role === 'host-admin') {
      const hostProfile = db.hostProfiles.find((profile) => profile.userId === identity.userId);
      if (!hostProfile?.setupCompletedAt || !hostProfile.setupCode || !hostProfile.adminName || !hostProfile.leagueName) {
        return res.status(409).json({ error: 'Complete mandatory post-payment host onboarding before creating events.' });
      }
    }
    const body = req.body as Partial<League> & {
      venueName?: string;
      venueAddress?: string;
      indoorOutdoor?: Venue['indoorOutdoor'];
      venueFields?: string[];
    };
    if (!body.name?.trim()) {
      return res.status(400).json({ error: 'League title is required' });
    }
    if (body.managedByBallOut !== undefined && typeof body.managedByBallOut !== 'boolean') {
      return res.status(400).json({ error: 'Choose whether Ball Out Soccer manages this league.' });
    }
    if (body.visibility !== undefined && body.visibility !== 'public' && body.visibility !== 'private') {
      return res.status(400).json({ error: 'Choose public or private visibility for this competition.' });
    }
    if (
      body.allowPublicFreeAgentApplications !== undefined &&
      typeof body.allowPublicFreeAgentApplications !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Choose whether public free agents can apply to this competition.' });
    }
    if (
      body.allowCrossLeagueSubs !== undefined &&
      typeof body.allowCrossLeagueSubs !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Choose whether cross-league substitutes are allowed.' });
    }
    if (
      body.blockSubRequestsDuringPlayoffs !== undefined &&
      typeof body.blockSubRequestsDuringPlayoffs !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Choose whether sub requests are blocked during playoffs.' });
    }
    if (body.primaryColor !== undefined && !/^#[0-9a-f]{6}$/i.test(body.primaryColor)) {
      return res.status(400).json({ error: 'Enter a valid six-digit hex color for the league theme.' });
    }
    if (
      body.theme !== undefined &&
      (!body.theme ||
        ![body.theme.primary, body.theme.secondary, body.theme.background, body.theme.surface, body.theme.textAccent]
          .every((color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)))
    ) {
      return res.status(400).json({ error: 'All five theme colors must be valid six-digit hex colors.' });
    }
    if (body.layoutId !== undefined && !HOSTING_LAYOUTS.some((layout) => layout.id === body.layoutId)) {
      return res.status(400).json({ error: 'Choose a valid competition layout.' });
    }
    if (body.customSlug !== undefined && body.customSlug !== '') {
      const customSlug = typeof body.customSlug === 'string' ? body.customSlug.trim().toLowerCase() : '';
      if (!/^[a-z0-9]+(?:-[a-z0-9]+){1,5}$/.test(customSlug) || customSlug.length > 40) {
        return res.status(400).json({ error: 'Custom URL slugs must use 2–6 lowercase words separated by hyphens.' });
      }
      if (db.leagues.some((league) => league.customSlug?.toLowerCase() === customSlug)) {
        return res.status(409).json({ error: 'That custom URL slug is already in use.' });
      }
    }
    if (
      body.externalRegistrationUrl !== undefined &&
      (typeof body.externalRegistrationUrl !== 'string' ||
        body.externalRegistrationUrl.trim().length > 2048 ||
        (body.externalRegistrationUrl.trim() !== '' && !isValidPublicHttpUrl(body.externalRegistrationUrl)))
    ) {
      return res.status(400).json({ error: 'Enter a valid HTTP(S) external registration website.' });
    }
    for (const [label, value, isImage] of [
      ['Sponsor URL', body.sponsorUrl, false],
      ['Sponsor image URL', body.sponsorImageUrl, true],
      ['League logo URL', body.logoUrl, true],
      ['League banner URL', body.bannerUrl, true],
    ] as const) {
      if (
        value !== undefined &&
        (typeof value !== 'string' ||
          value.trim().length > 2048 ||
          (isImage ? !isValidLeagueImageUrl(value) : value.trim() !== '' && !isValidPublicHttpUrl(value)))
      ) {
        return res.status(400).json({ error: `Enter a valid ${label}.` });
      }
    }
    if (body.sponsorName !== undefined && (typeof body.sponsorName !== 'string' || body.sponsorName.trim().length > 100)) {
      return res.status(400).json({ error: 'Sponsor names must be 100 characters or fewer.' });
    }
    if (body.sport !== undefined && !['soccer', 'basketball', 'volleyball'].includes(body.sport)) {
      return res.status(400).json({ error: 'Choose Soccer, Basketball, or Volleyball as the sport.' });
    }
    const managedByBallOut = body.managedByBallOut !== false;
    const hostEmail = typeof body.hostEmail === 'string' ? body.hostEmail.trim().toLowerCase() : '';
    const hostSocialUrl = typeof body.hostSocialUrl === 'string' ? body.hostSocialUrl.trim() : '';
    if (!isValidPublicContactEmail(hostEmail)) {
      return res.status(400).json({ error: 'Enter a valid host contact email address.' });
    }
    const ownerUserId = identity.role === 'host-admin'
      ? identity.userId
      : await findHostUserId(hostEmail);
    if (
      typeof body.customSlug === 'string' &&
      body.customSlug.trim() !== '' &&
      identity.role === 'host-admin' &&
      !hostingFeatureEnabled(ownerUserId || identity.userId, 'custom-slug')
    ) {
      return res.status(403).json({ error: 'Custom event URLs are available on the Enterprise plan.' });
    }
    if (
      body.layoutId !== undefined &&
      identity.role === 'host-admin' &&
      (
        !hostingFeatureEnabled(ownerUserId || identity.userId, `layout-${body.layoutId}`)
      )
    ) {
      return res.status(403).json({ error: 'This player page layout is not included in your hosting plan.' });
    }
    if (ownerUserId) {
      const capacityError = hostCapacityErrorForAddition(ownerUserId, {
        events: 1,
        teams: 0,
        players: 0,
      });
      if (capacityError) return res.status(409).json({ error: capacityError });
    }
    if (
      hostSocialUrl.length > 2048 ||
      (!managedByBallOut && hostSocialUrl !== '' && !isValidPublicHttpUrl(hostSocialUrl))
    ) {
      return res.status(400).json({ error: 'Enter a valid HTTP(S) host social media URL.' });
    }
    const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
    if (
      body.imageUrl !== undefined &&
      (typeof body.imageUrl !== 'string' ||
        imageUrl.length > 2048 ||
        !isValidLeagueImageUrl(imageUrl))
    ) {
      return res.status(400).json({ error: 'Enter a valid HTTP(S) image URL or upload an image.' });
    }
    if (
      body.registrationAudience !== undefined &&
      body.registrationAudience !== 'free-agents-only' &&
      body.registrationAudience !== 'teams-and-free-agents'
    ) {
      return res.status(400).json({ error: 'Choose a valid event registration audience.' });
    }
    if (
      body.allowOnCallRegistration !== undefined &&
      typeof body.allowOnCallRegistration !== 'boolean'
    ) {
      return res.status(400).json({ error: 'On-call registration must be enabled or disabled.' });
    }
    if (
      body.tournamentEventFormat !== undefined &&
      ![
        'standard',
        'pickup-soccer',
        'pickup-basketball',
        'pickup-volleyball',
        'two-team-event',
      ].includes(body.tournamentEventFormat)
    ) {
      return res.status(400).json({ error: 'Choose a valid tournament event format.' });
    }
    if (
      body.tournamentEventFormat !== undefined &&
      body.tournamentEventFormat !== 'standard' &&
      body.leagueType !== 'Tournament'
    ) {
      return res.status(400).json({ error: 'One-day event formats require the Tournament type.' });
    }
    if (body.division !== undefined && !['Male', 'Female', 'Co-Ed', 'Any'].includes(body.division)) {
      return res.status(400).json({ error: 'Choose a valid league division.' });
    }
    if (body.division === 'Any' && body.leagueType !== 'Tournament') {
      return res.status(400).json({ error: 'The Any division is available for tournaments and one-day events.' });
    }
    if (body.competitionStructure !== undefined && !isCompetitionStructure(body.competitionStructure)) {
      return res.status(400).json({ error: 'Choose a valid competition structure.' });
    }
    const competitionStructure = body.competitionStructure ?? (body.leagueType === 'Tournament' ? 'knockout-only' : 'league-only');
    const maxTeams = Number(body.maxTeams ?? 10);
    if (!Number.isInteger(maxTeams) || maxTeams < 0 || maxTeams > 128) {
      return res.status(400).json({ error: 'Tournament and league capacity must be between 0 and 128 teams.' });
    }
    if (
      (isPickupTournamentFormat(body.tournamentEventFormat) ||
        body.tournamentEventFormat === 'two-team-event') &&
      maxTeams < 2
    ) {
      return res.status(400).json({ error: 'One-day events need capacity for at least 2 teams.' });
    }
    const pickupMaxPlayers = Number(body.maxPlayers ?? 14);
    const pickupGoalkeeperCap =
      body.pickupGoalkeeperCap === null ? null : Number(body.pickupGoalkeeperCap ?? 2);
    const pickupOutfieldCap =
      body.pickupOutfieldCap === null ? null : Number(body.pickupOutfieldCap ?? 12);
    if (isPickupTournamentFormat(body.tournamentEventFormat)) {
      if (!Number.isInteger(pickupMaxPlayers) || pickupMaxPlayers < 1 || pickupMaxPlayers > 128) {
        return res.status(400).json({ error: 'Pickup player capacity must be between 1 and 128 players.' });
      }
      for (const [label, cap] of [
        ['Goalkeeper', pickupGoalkeeperCap],
        ['Outfield', pickupOutfieldCap],
      ] as const) {
        if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > pickupMaxPlayers)) {
          return res.status(400).json({ error: `${label} cap must be between 0 and the pickup player capacity, or left blank.` });
        }
      }
    }
    const requestedKnockoutTeamCount = Number(
      body.knockoutTeamCount ?? Math.max(2, Math.min(4, maxTeams))
    );
    if (competitionStructure !== 'league-only' && maxTeams >= 2 && (
      !Number.isInteger(requestedKnockoutTeamCount) ||
      requestedKnockoutTeamCount < 2 ||
      requestedKnockoutTeamCount > 128 ||
      requestedKnockoutTeamCount > maxTeams
    )) {
      return res.status(400).json({ error: 'Knockout qualifiers must be a whole number between 2 and the competition capacity.' });
    }
    const knockoutTeamCount =
      competitionStructure === 'league-only'
        ? Number.isInteger(requestedKnockoutTeamCount) && requestedKnockoutTeamCount >= 2
          ? Math.max(2, Math.min(requestedKnockoutTeamCount, maxTeams))
          : Math.max(2, Math.min(4, maxTeams))
        : maxTeams < 2
          ? Math.max(2, requestedKnockoutTeamCount || 2)
          : requestedKnockoutTeamCount;
    for (const [field, value] of [
      ['Team entry fee', body.entryFeeTeam],
      ['Solo entry fee', body.entryFeeSolo],
    ] as const) {
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
        return res.status(400).json({ error: `${field} must be a valid amount of $0 or more.` });
      }
    }
    if (body.tournamentEventDates !== undefined && !isValidTournamentEventDates(body.tournamentEventDates)) {
      return res.status(400).json({ error: 'Tournament event dates must be valid, chronological dates in YYYY-MM-DD format.' });
    }
    const existingVenue = body.venueId ? db.venues.find((v) => v.id === body.venueId) : undefined;
    const typedVenueName = (body.venueName || existingVenue?.name || '').trim();
    if (!typedVenueName) {
      return res.status(400).json({ error: 'Venue / field name must be typed manually' });
    }
    const cityName = (body.city || existingVenue?.city || '').trim() || 'Custom City';
    if (!db.cities.some((c) => c.toLowerCase() === cityName.toLowerCase())) {
      db.cities.push(cityName);
    }

    let venue = existingVenue || db.venues.find(
      (v) => v.name.toLowerCase() === typedVenueName.toLowerCase() && v.city.toLowerCase() === cityName.toLowerCase()
    );
    if (!venue) {
      const cleanAddress = (body.venueAddress || `${typedVenueName}, ${cityName}`).trim();
      const fields =
        Array.isArray(body.venueFields) && body.venueFields.length > 0
          ? body.venueFields
          : ['Turf 1', 'Turf 2'];
      venue = {
        id: uid('ven'),
        city: cityName,
        region: String(body.region || '').trim() || undefined,
        country: String(body.country || '').trim() || undefined,
        name: typedVenueName,
        address: cleanAddress,
        neighborhood: cityName,
        indoorOutdoor: body.indoorOutdoor || 'Outdoor Turf',
        surface: 'Synthetic Turf',
        fields,
        mapsUrl: `https://maps.google.com/?q=${encodeURIComponent(cleanAddress)}`,
      };
      db.venues.push(venue);
    }

    const gameWeeks = Math.max(1, Number(body.gameWeeks) || 15);
    const gamesPerWeek = body.gamesPerWeek === 2 ? 2 : 1;
    const entryFeeTeam =
      body.entryFeeTeam !== undefined && Number(body.entryFeeTeam) >= 0
        ? Number(body.entryFeeTeam)
        : 2500;
    const entryFeeSolo =
      body.entryFeeSolo !== undefined && Number(body.entryFeeSolo) >= 0
        ? Number(body.entryFeeSolo)
        : 250;
    const rosterMaxCap = Math.max(5, Number(body.rosterMaxCap) || 11);
    const defaultMinimum =
      body.format === '5v5' ? 5 : body.format === '6v6' ? 6 : body.format === '11v11' ? 11 : 7;
    const requestedMinimum =
      body.minPlayersToConfirm === undefined
        ? defaultMinimum
        : Number(body.minPlayersToConfirm);
    if (!Number.isSafeInteger(requestedMinimum) || requestedMinimum < 0) {
      return res.status(400).json({ error: 'Players to confirm must be a non-negative whole number.' });
    }
    const minPlayersToConfirm = requestedMinimum;
    const transferWindowOpenWeek = Math.min(
      gameWeeks,
      Math.max(1, Math.floor(Number(body.transferWindowOpenWeek) || 1))
    );
    const transferDeadlineWeek = Math.min(
      gameWeeks,
      Math.max(
        transferWindowOpenWeek,
        Math.floor(Number(body.transferDeadlineWeek) || transferWindowOpenWeek)
      )
    );

    const newLeague: League = {
      id: uid('lg'),
      ownerUserId,
      sport: identity.role === 'host-admin'
        ? body.sport ?? db.hostProfiles.find((profile) => profile.userId === identity.userId)?.primarySport
        : body.sport,
      hostOrganizationType: identity.role === 'host-admin'
        ? db.hostProfiles.find((profile) => profile.userId === identity.userId)?.organizationType
        : undefined,
      hostOrganizationName: identity.role === 'host-admin'
        ? (() => {
            const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
            return profile?.organizationType === 'school'
              ? profile.schoolName
              : profile?.organizationType === 'business'
                ? profile.businessName
                : profile?.organizerHandle;
          })()
        : undefined,
      visibility: body.visibility || 'public',
      allowPublicFreeAgentApplications: Boolean(body.allowPublicFreeAgentApplications),
      allowCrossLeagueSubs: Boolean(body.allowCrossLeagueSubs),
      blockSubRequestsDuringPlayoffs: body.blockSubRequestsDuringPlayoffs !== false,
      primaryColor: body.theme?.primary || body.primaryColor || undefined,
      theme: body.theme,
      layoutId: body.layoutId || 'classic',
      customSlug: typeof body.customSlug === 'string' ? body.customSlug.trim().toLowerCase() || undefined : undefined,
      externalRegistrationUrl:
        typeof body.externalRegistrationUrl === 'string'
          ? body.externalRegistrationUrl.trim() || undefined
          : undefined,
      sponsorName: typeof body.sponsorName === 'string' ? body.sponsorName.trim() || undefined : undefined,
      sponsorUrl: typeof body.sponsorUrl === 'string' ? body.sponsorUrl.trim() || undefined : undefined,
      sponsorImageUrl: typeof body.sponsorImageUrl === 'string' ? body.sponsorImageUrl.trim() || undefined : undefined,
      logoUrl: body.logoUrl || undefined,
      bannerUrl: typeof body.bannerUrl === 'string' ? body.bannerUrl.trim() || undefined : undefined,
      name: body.name.trim(),
      city: cityName,
      region: String(body.region || '').trim() || undefined,
      country: String(body.country || '').trim() || undefined,
      description: body.description || '',
      rulesSummary: body.rulesSummary || '',
      managedByBallOut,
      hostEmail,
      hostSocialUrl: managedByBallOut ? undefined : hostSocialUrl || undefined,
      leagueType: body.leagueType || 'League',
      tournamentEventFormat:
        body.leagueType === 'Tournament' ? body.tournamentEventFormat || 'standard' : undefined,
      registrationAudience: body.registrationAudience || 'teams-and-free-agents',
      allowOnCallRegistration: body.allowOnCallRegistration !== false,
      competitionStructure,
      knockoutTeamCount,
      status: body.status || 'TESTING',
      venueId: venue.id,
      locationName: `${cityName}${body.region ? `, ${String(body.region).trim()}` : ''} · ${venue.name}`,
      dayOfWeek: body.dayOfWeek || 'Sunday',
      format: body.format || '7v7',
      division: body.division || 'Co-Ed',
      skillLevel: body.skillLevel || 'Competitive',
      entryFeeTeam,
      entryFeeSolo,
      maxTeams,
      maxPlayers: isPickupTournamentFormat(body.tournamentEventFormat) ? pickupMaxPlayers : undefined,
      pickupGoalkeeperCap:
        body.tournamentEventFormat === 'pickup-soccer' ? pickupGoalkeeperCap : undefined,
      pickupOutfieldCap:
        body.tournamentEventFormat === 'pickup-soccer' ? pickupOutfieldCap : undefined,
      rosterMaxCap,
      minPlayersToConfirm,
      coedMaleCap: Number(body.coedMaleCap ?? 7),
      coedFemaleCap: Number(body.coedFemaleCap ?? 4),
      autoFlipEnabled: body.autoFlipEnabled ?? true,
      deadlineHoursRemaining: Number(body.deadlineHoursRemaining ?? 72),
      gameWeeks,
      gamesPerWeek,
      currentWeek: 1,
      totalWeeks: competitionTotalWeeks(competitionStructure, gameWeeks, knockoutTeamCount),
      transferWindowOpenWeek,
      transferDeadlineWeek,
      transferExtensionWeeks: Math.max(0, Number(body.transferExtensionWeeks ?? 1)),
      gameDurationMins: Number(body.gameDurationMins) || 55,
      playoffMinGames: Number(body.playoffMinGames) || 2,
      rosterLocked: Boolean(body.rosterLocked),
      isPlayoffsActive: false,
      requireAdminTransferSignOff: Boolean(body.requireAdminTransferSignOff),
      customPrizeText: body.customPrizeText || 'Cash Prize ($500 – $1,000+)',
      dynamicPrizeScaling: false,
      prizeTiers: [],
      imageUrl: imageUrl || '/src/assets/images/league_turf_downtown_1795345163078.jpg',
      startDate: body.tournamentEventDates?.[0] || body.startDate || 'Kickoff Date TBD',
      matchTimeWindow: body.matchTimeWindow || '3:00 PM – 9:00 PM',
      tournamentEventDates: body.tournamentEventDates || [],
    };
    db.leagues.push(newLeague);
    if (scheduleOnlyAccess) {
      const standaloneSubscription = db.leagueLinkSubscriptions?.find(
        (subscription) =>
          subscription.userId === identity.userId &&
          !subscription.leagueId &&
          subscription.status === 'active' &&
          (!subscription.currentPeriodEnd ||
            Date.parse(subscription.currentPeriodEnd) > Date.now())
      );
      if (standaloneSubscription) standaloneSubscription.leagueId = newLeague.id;
    }
    if (identity.role === 'host-admin') {
      const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
      if (profile) profile.lastActivityAt = new Date().toISOString();
    }
    if (
      !scheduleOnlyAccess &&
      newLeague.division === 'Co-Ed' &&
      !db.championsCup.linkedLeagueIds.includes(newLeague.id)
    ) {
      db.championsCup.linkedLeagueIds.push(newLeague.id);
    }
    saveDatabase(db);
    const waitlistNotification =
      newLeague.status === 'DRAFT' ? undefined : await notifyWaitlistForLeague(newLeague, 'posted');
    res.json({ db, waitlistNotification });
  });

  app.patch('/api/leagues/:id', async (req, res) => {
    const league = db.leagues.find((l) => l.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found' });
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const scheduleOnlyAccess =
      identity.role === 'host-admin' && hasScheduleOnlyAccess(identity.userId);
    if (scheduleOnlyAccess) {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Submit valid league page details.' });
      }
      const allowedFields = new Set([
        'name',
        'city',
        'description',
        'externalRegistrationUrl',
        'venueName',
        'venueAddress',
      ]);
      if (
        league.ownerUserId !== identity.userId ||
        !hasActiveLeagueLinkSubscription(identity.userId, league.id) ||
        Object.keys(req.body || {}).some((field) => !allowedFields.has(field))
      ) {
        return res.status(403).json({
          error: 'Link Your League access is limited to league details and its schedule.',
        });
      }
      const pageDetails = req.body as Record<string, unknown>;
      for (const [field, value, maxLength] of [
        ['League name', pageDetails.name, 100],
        ['City', pageDetails.city, 100],
        ['League details', pageDetails.description, 2000],
        ['Venue / field', pageDetails.venueName, 120],
        ['Venue address', pageDetails.venueAddress, 200],
      ] as const) {
        if (
          value !== undefined &&
          (typeof value !== 'string' ||
            value.trim().length > maxLength ||
            (['League name', 'City', 'Venue / field'].includes(field) && !value.trim()))
        ) {
          return res.status(400).json({
            error: `${field} must be a non-empty string of ${maxLength} characters or fewer.`,
          });
        }
      }
    }
    const previousStatus = league.status;
    const previousDivision = league.division;
    const previousMaxTeams = league.maxTeams;
    const previousMaxPlayers = league.maxPlayers;
    const body = req.body as Partial<League> & {
      venueName?: string;
      venueAddress?: string;
      indoorOutdoor?: Venue['indoorOutdoor'];
      venueFields?: string[];
      entryFeeDeposit?: number;
    };
    if (body.visibility !== undefined && body.visibility !== 'public' && body.visibility !== 'private') {
      return res.status(400).json({ error: 'Choose public or private visibility for this competition.' });
    }
    if (
      body.allowPublicFreeAgentApplications !== undefined &&
      typeof body.allowPublicFreeAgentApplications !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Choose whether public free agents can apply to this competition.' });
    }
    if (
      body.allowCrossLeagueSubs !== undefined &&
      typeof body.allowCrossLeagueSubs !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Choose whether cross-league substitutes are allowed.' });
    }
    if (
      body.blockSubRequestsDuringPlayoffs !== undefined &&
      typeof body.blockSubRequestsDuringPlayoffs !== 'boolean'
    ) {
      return res.status(400).json({ error: 'Choose whether sub requests are blocked during playoffs.' });
    }
    if (body.primaryColor !== undefined && !/^#[0-9a-f]{6}$/i.test(body.primaryColor)) {
      return res.status(400).json({ error: 'Enter a valid six-digit hex color for the league theme.' });
    }
    if (
      body.theme !== undefined &&
      (!body.theme ||
        ![body.theme.primary, body.theme.secondary, body.theme.background, body.theme.surface, body.theme.textAccent]
          .every((color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)))
    ) {
      return res.status(400).json({ error: 'All five theme colors must be valid six-digit hex colors.' });
    }
    if (body.layoutId !== undefined && !HOSTING_LAYOUTS.some((layout) => layout.id === body.layoutId)) {
      return res.status(400).json({ error: 'Choose a valid competition layout.' });
    }
    if (
      body.layoutId !== undefined &&
      identity.role === 'host-admin' &&
      !hostingFeatureEnabled(identity.userId, `layout-${body.layoutId}`, league.id)
    ) {
      return res.status(403).json({ error: 'This player page layout is not included in your hosting plan.' });
    }
    if (body.customSlug !== undefined && body.customSlug !== '') {
      const customSlug = typeof body.customSlug === 'string' ? body.customSlug.trim().toLowerCase() : '';
      if (!/^[a-z0-9]+(?:-[a-z0-9]+){1,5}$/.test(customSlug) || customSlug.length > 40) {
        return res.status(400).json({ error: 'Custom URL slugs must use 2–6 lowercase words separated by hyphens.' });
      }
      if (db.leagues.some((entry) => entry.id !== league.id && entry.customSlug?.toLowerCase() === customSlug)) {
        return res.status(409).json({ error: 'That custom URL slug is already in use.' });
      }
      if (identity.role === 'host-admin' && !hostingFeatureEnabled(identity.userId, 'custom-slug', league.id)) {
        return res.status(403).json({ error: 'Custom event URLs are available on the Enterprise plan.' });
      }
    }
    if (
      body.externalRegistrationUrl !== undefined &&
      (typeof body.externalRegistrationUrl !== 'string' ||
        body.externalRegistrationUrl.trim().length > 2048 ||
        (body.externalRegistrationUrl.trim() !== '' && !isValidPublicHttpUrl(body.externalRegistrationUrl)))
    ) {
      return res.status(400).json({ error: 'Enter a valid HTTP(S) external registration website.' });
    }
    for (const [label, value, isImage] of [
      ['Sponsor URL', body.sponsorUrl, false],
      ['Sponsor image URL', body.sponsorImageUrl, true],
    ] as const) {
      if (
        value !== undefined &&
        (typeof value !== 'string' ||
          value.trim().length > 2048 ||
          (isImage ? !isValidLeagueImageUrl(value) : value.trim() !== '' && !isValidPublicHttpUrl(value)))
      ) {
        return res.status(400).json({ error: `Enter a valid ${label}.` });
      }
    }
    if (body.sponsorName !== undefined && (typeof body.sponsorName !== 'string' || body.sponsorName.trim().length > 100)) {
      return res.status(400).json({ error: 'Sponsor names must be 100 characters or fewer.' });
    }
    if (
      body.imageUrl !== undefined &&
      (typeof body.imageUrl !== 'string' ||
        body.imageUrl.trim().length > 2048 ||
        !isValidLeagueImageUrl(body.imageUrl))
    ) {
      return res.status(400).json({ error: 'Enter a valid HTTP(S) image URL or upload an image.' });
    }
    if (body.managedByBallOut !== undefined && typeof body.managedByBallOut !== 'boolean') {
      return res.status(400).json({ error: 'Choose whether Ball Out Soccer manages this league.' });
    }
    const nextManagedByBallOut = body.managedByBallOut ?? (league.managedByBallOut !== false);
    const hostEmail =
      typeof body.hostEmail === 'string'
        ? body.hostEmail.trim().toLowerCase()
        : String(league.hostEmail || '').trim().toLowerCase();
    const hostSocialUrl =
      typeof body.hostSocialUrl === 'string'
        ? body.hostSocialUrl.trim()
        : String(league.hostSocialUrl || '').trim();
    if (
      (body.managedByBallOut !== undefined || body.hostEmail !== undefined) &&
      !isValidPublicContactEmail(hostEmail)
    ) {
      return res.status(400).json({ error: 'Enter a valid host contact email address.' });
    }
    if (
      body.hostSocialUrl !== undefined &&
      (hostSocialUrl.length > 2048 ||
        (!nextManagedByBallOut && hostSocialUrl !== '' && !isValidPublicHttpUrl(hostSocialUrl)))
    ) {
      return res.status(400).json({ error: 'Enter a valid HTTP(S) host social media URL.' });
    }
    if (
      body.registrationAudience !== undefined &&
      body.registrationAudience !== 'free-agents-only' &&
      body.registrationAudience !== 'teams-and-free-agents'
    ) {
      return res.status(400).json({ error: 'Choose a valid event registration audience.' });
    }
    if (
      body.tournamentEventFormat !== undefined &&
      ![
        'standard',
        'pickup-soccer',
        'pickup-basketball',
        'pickup-volleyball',
        'two-team-event',
      ].includes(body.tournamentEventFormat)
    ) {
      return res.status(400).json({ error: 'Choose a valid tournament event format.' });
    }
    if (
      body.tournamentEventFormat !== undefined &&
      body.tournamentEventFormat !== 'standard' &&
      (body.leagueType ?? league.leagueType) !== 'Tournament'
    ) {
      return res.status(400).json({ error: 'One-day event formats require the Tournament type.' });
    }
    const updatedGameWeeks = Number(body.gameWeeks ?? league.gameWeeks);
    const updatedMaxTeams = Number(body.maxTeams ?? league.maxTeams);
    const updatedEventFormat = body.tournamentEventFormat ?? league.tournamentEventFormat ?? 'standard';
    const currentPickupPlayerCount = pickupPlayerCount(league.id);
    const updatedPickupMaxPlayers = Number(
      body.maxPlayers ?? league.maxPlayers ?? Math.max(14, currentPickupPlayerCount)
    );
    const updatedPickupGoalkeeperCap =
      body.pickupGoalkeeperCap === null
        ? null
        : Number(body.pickupGoalkeeperCap ?? league.pickupGoalkeeperCap ?? 2);
    const updatedPickupOutfieldCap =
      body.pickupOutfieldCap === null
        ? null
        : Number(body.pickupOutfieldCap ?? league.pickupOutfieldCap ?? 12);
    if (
      body.maxTeams !== undefined &&
      (!Number.isInteger(updatedMaxTeams) || updatedMaxTeams < 0 || updatedMaxTeams > 128)
    ) {
      return res.status(400).json({ error: 'Tournament and league capacity must be between 0 and 128 teams.' });
    }
    if (updatedEventFormat !== 'standard' && updatedMaxTeams < 2) {
      return res.status(400).json({ error: 'One-day events need capacity for at least 2 teams.' });
    }
    if (isPickupTournamentFormat(updatedEventFormat)) {
      if (
        !Number.isInteger(updatedPickupMaxPlayers) ||
        updatedPickupMaxPlayers < 1 ||
        updatedPickupMaxPlayers > 128
      ) {
        return res.status(400).json({ error: 'Pickup player capacity must be between 1 and 128 players.' });
      }
      if (currentPickupPlayerCount > updatedPickupMaxPlayers) {
        return res.status(409).json({ error: 'Pickup capacity cannot be lower than the number of registered players.' });
      }
      for (const [label, cap, positionCount] of [
        ['Goalkeeper', updatedPickupGoalkeeperCap, pickupPositionCount(league.id, 'GK')],
        ['Outfield', updatedPickupOutfieldCap, pickupPositionCount(league.id, 'DEF')],
      ] as const) {
        if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > updatedPickupMaxPlayers)) {
          return res.status(400).json({ error: `${label} cap must be between 0 and the pickup player capacity, or left blank.` });
        }
        if (cap !== null && positionCount > cap) {
          return res.status(409).json({ error: `${label} cap cannot be lower than the number of registered ${label.toLowerCase()} players.` });
        }
      }
    }
    if (
      body.maxTeams !== undefined &&
      db.teams.filter((team) => team.leagueId === league.id).length > updatedMaxTeams
    ) {
      return res.status(409).json({ error: 'Capacity cannot be lower than the number of registered teams.' });
    }
    for (const [field, value] of [
      ['Team entry fee', body.entryFeeTeam],
      ['Solo entry fee', body.entryFeeSolo],
    ] as const) {
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
        return res.status(400).json({ error: `${field} must be a valid amount of $0 or more.` });
      }
    }
    if (body.tournamentEventDates !== undefined && !isValidTournamentEventDates(body.tournamentEventDates)) {
      return res.status(400).json({ error: 'Tournament event dates must be valid, chronological dates in YYYY-MM-DD format.' });
    }
    if (body.division !== undefined && !['Male', 'Female', 'Co-Ed', 'Any'].includes(body.division)) {
      return res.status(400).json({ error: 'Choose a valid league division.' });
    }
    const updatedDivision: LeagueDivision = body.division ?? league.division;
    const updatedLeagueType = body.leagueType ?? league.leagueType;
    if (updatedDivision === 'Any' && updatedLeagueType !== 'Tournament') {
      return res.status(400).json({ error: 'The Any division is available for tournaments and one-day events.' });
    }
    if (body.division !== undefined && body.division !== league.division) {
      const incompatiblePlayer = db.players.find(
        (player) =>
          player.leagueId === league.id &&
          !checkDivisionGenderEligibility(updatedDivision, player.gender || 'Male').allowed
      );
      if (incompatiblePlayer) {
        return res.status(409).json({
          error: `Cannot change this league to ${updatedDivision} while ${incompatiblePlayer.name} is registered with an incompatible gender.`,
        });
      }
    }
    const existingCompetitionStructure = league.competitionStructure ?? (league.leagueType === 'Tournament' ? 'knockout-only' : 'league-only');
    const updatedCompetitionStructure = body.competitionStructure ?? existingCompetitionStructure;
    const requestedKnockoutTeamCount = Number(
      body.knockoutTeamCount ??
        league.knockoutTeamCount ??
        Math.max(2, Math.min(4, updatedMaxTeams))
    );
    const hasKnockoutConfigurationChange =
      body.competitionStructure !== undefined ||
      body.knockoutTeamCount !== undefined ||
      body.maxTeams !== undefined;
    if (body.competitionStructure !== undefined && !isCompetitionStructure(body.competitionStructure)) {
      return res.status(400).json({ error: 'Choose a valid competition structure.' });
    }
    if (
      updatedCompetitionStructure !== 'league-only' &&
      updatedMaxTeams >= 2 &&
      hasKnockoutConfigurationChange &&
      (!Number.isInteger(requestedKnockoutTeamCount) ||
        requestedKnockoutTeamCount < 2 ||
        requestedKnockoutTeamCount > 128 ||
        requestedKnockoutTeamCount > updatedMaxTeams)
    ) {
      return res.status(400).json({ error: 'Knockout qualifiers must be a whole number between 2 and the competition capacity.' });
    }
    const updatedKnockoutTeamCount =
      updatedCompetitionStructure === 'league-only'
        ? Number.isInteger(requestedKnockoutTeamCount) && requestedKnockoutTeamCount >= 2
          ? Math.max(2, Math.min(requestedKnockoutTeamCount, updatedMaxTeams))
          : Math.max(2, Math.min(4, updatedMaxTeams))
        : updatedMaxTeams < 2
          ? Math.max(2, requestedKnockoutTeamCount || 2)
          : requestedKnockoutTeamCount;
    const hasGeneratedMatches = db.matches.some((match) => match.leagueId === league.id);
    if (
      hasGeneratedMatches &&
      ((body.competitionStructure !== undefined && updatedCompetitionStructure !== existingCompetitionStructure) ||
        (body.knockoutTeamCount !== undefined && updatedKnockoutTeamCount !== (league.knockoutTeamCount ?? 4)))
    ) {
      return res.status(409).json({ error: 'Competition phases and bracket size cannot be changed after fixtures are generated.' });
    }
    const updatedRosterMax = Math.max(1, Math.floor(Number(body.rosterMaxCap ?? league.rosterMaxCap) || 11));
    const defaultMinimum =
      league.format === '5v5' ? 5 : league.format === '6v6' ? 6 : league.format === '11v11' ? 11 : 7;
    const requestedMinimum = Math.floor(
      Number(body.minPlayersToConfirm ?? league.minPlayersToConfirm ?? defaultMinimum)
    );
    if (
      body.minPlayersToConfirm !== undefined &&
      (!Number.isSafeInteger(Number(body.minPlayersToConfirm)) ||
        Number(body.minPlayersToConfirm) < 0)
    ) {
      return res.status(400).json({ error: 'Players to confirm must be a non-negative whole number.' });
    }
    if (
      body.transferWindowOpenWeek !== undefined ||
      body.transferDeadlineWeek !== undefined ||
      body.gameWeeks !== undefined
    ) {
      const openWeek = Number(body.transferWindowOpenWeek ?? league.transferWindowOpenWeek ?? 1);
      const endWeek = Number(body.transferDeadlineWeek ?? league.transferDeadlineWeek);
      if (
        !Number.isInteger(updatedGameWeeks) ||
        updatedGameWeeks < 1 ||
        !Number.isInteger(openWeek) ||
        openWeek < 1 ||
        openWeek > updatedGameWeeks ||
        !Number.isInteger(endWeek) ||
        endWeek > updatedGameWeeks ||
        endWeek < openWeek
      ) {
        return res.status(400).json({ error: `Transfer window weeks must be valid and end no earlier than the opening week (1-${updatedGameWeeks}).` });
      }
    }
    const {
      venueName,
      venueAddress,
      indoorOutdoor,
      venueFields,
      entryFeeDeposit: _ignoredDeposit,
      teamBalanceDueDate: _ignoredBalanceDueDate,
      ownerUserId: requestedOwnerUserId,
      inviteCodeHash: _ignoredInviteCodeHash,
      ...leagueFields
    } = body;
    void _ignoredDeposit;
    void _ignoredBalanceDueDate;
    void _ignoredInviteCodeHash;
    void requestedOwnerUserId;
    Object.assign(league, leagueFields, {
      division: updatedDivision,
      competitionStructure: updatedCompetitionStructure,
      knockoutTeamCount: updatedKnockoutTeamCount,
      rosterMaxCap: updatedRosterMax,
      minPlayersToConfirm: Math.max(0, requestedMinimum),
      dynamicPrizeScaling: false,
      prizeTiers: [],
      ...(isPickupTournamentFormat(updatedEventFormat)
        ? {
            maxPlayers: updatedPickupMaxPlayers,
            pickupGoalkeeperCap:
              updatedEventFormat === 'pickup-soccer' ? updatedPickupGoalkeeperCap : undefined,
            pickupOutfieldCap:
              updatedEventFormat === 'pickup-soccer' ? updatedPickupOutfieldCap : undefined,
          }
        : {
            maxPlayers: undefined,
            pickupGoalkeeperCap: undefined,
            pickupOutfieldCap: undefined,
          }),
      ...(body.managedByBallOut !== undefined || body.hostEmail !== undefined
        ? { managedByBallOut: nextManagedByBallOut, hostEmail }
        : {}),
      ...(body.hostSocialUrl !== undefined || body.managedByBallOut !== undefined
        ? { hostSocialUrl: nextManagedByBallOut ? undefined : hostSocialUrl || undefined }
        : {}),
    });
    if (body.externalRegistrationUrl !== undefined) {
      league.externalRegistrationUrl = body.externalRegistrationUrl.trim() || undefined;
    }
    if (identity.role === 'admin' && body.hostEmail !== undefined) {
      league.ownerUserId = await findHostUserId(hostEmail);
    } else if (identity.role === 'host-admin') {
      league.ownerUserId = identity.userId;
    }
    if (body.tournamentEventDates !== undefined && league.leagueType === 'Tournament') {
      if (body.tournamentEventDates[0]) league.startDate = body.tournamentEventDates[0];
      for (const match of db.matches) {
        if (
          match.leagueId === league.id &&
          match.status === 'Scheduled' &&
          (match.stage === 'Group' ||
            match.stage === 'Preliminary' ||
            match.stage === 'RoundOf64' ||
            match.stage === 'RoundOf32' ||
            match.stage === 'RoundOf16' ||
            match.stage === 'Quarterfinal' ||
            match.stage === 'Semifinal' ||
            match.stage === 'Final')
        ) {
          match.scheduledDate = getTournamentEventDate(league, match.week) || match.scheduledDate;
        }
      }
    }

    if (body.city && !db.cities.some((c) => c.toLowerCase() === body.city!.trim().toLowerCase())) {
      db.cities.push(body.city.trim());
    }

    let ven = db.venues.find((v) => v.id === league.venueId);
    const targetCity = (league.city || ven?.city || 'Custom City').trim();

    if (venueName && venueName.trim()) {
      const cleanVenue = venueName.trim();
      if (!ven) {
        ven = {
          id: uid('ven'),
          city: targetCity,
          region: league.region,
          country: league.country,
          name: cleanVenue,
          address: venueAddress?.trim() || `${cleanVenue}, ${targetCity}`,
          neighborhood: targetCity,
          indoorOutdoor: indoorOutdoor || 'Outdoor Turf',
          surface: 'Synthetic Turf',
          fields: venueFields && venueFields.length > 0 ? venueFields : ['Turf 1', 'Turf 2'],
          mapsUrl: `https://maps.google.com/?q=${encodeURIComponent(venueAddress?.trim() || `${cleanVenue}, ${targetCity}`)}`,
        };
        db.venues.push(ven);
        league.venueId = ven.id;
      } else {
        ven.name = cleanVenue;
        ven.city = targetCity;
        ven.region = league.region;
        ven.country = league.country;
      }
    } else if (body.venueId) {
      const targetVen = db.venues.find((v) => v.id === body.venueId);
      if (targetVen) {
        ven = targetVen;
        league.city = body.city || targetVen.city;
      }
    }

    if (ven) {
      if (venueAddress?.trim()) {
        ven.address = venueAddress.trim();
        ven.mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(ven.address)}`;
      }
      if (indoorOutdoor) ven.indoorOutdoor = indoorOutdoor;
      if (Array.isArray(venueFields) && venueFields.length > 0) ven.fields = venueFields;
      ven.city = targetCity;
      ven.region = league.region;
      ven.country = league.country;
      league.locationName = `${targetCity}${league.region ? `, ${league.region}` : ''} · ${ven.name}`;
    } else if (body.city) {
      league.locationName = `${body.city} · ${league.locationName.split('·').pop()?.trim() || 'Turf'}`;
    }

    league.totalWeeks = competitionTotalWeeks(
      updatedCompetitionStructure,
      updatedGameWeeks,
      updatedKnockoutTeamCount
    );
    if (body.rosterMaxCap) {
      db.teams.forEach((t) => {
        if (t.leagueId === league.id) t.rosterLimit = Number(body.rosterMaxCap);
      });
    }
    if (league.division === 'Co-Ed' && !db.championsCup.linkedLeagueIds.includes(league.id)) {
      db.championsCup.linkedLeagueIds.push(league.id);
    } else if (previousDivision === 'Co-Ed' && league.division !== 'Co-Ed') {
      db.championsCup.linkedLeagueIds = db.championsCup.linkedLeagueIds.filter((id) => id !== league.id);
      const seeds = computeChampionsCupSeeds(
        db.championsCup.linkedLeagueIds,
        db.leagues,
        db.teams,
        db.matches
      );
      db.championsCup.matches = generateAutoScaledCupMatches(seeds);
    }
    saveDatabase(db);
    const waitlistNotification =
      previousStatus === 'DRAFT' && league.status !== 'DRAFT' && league.status !== 'COMPLETED'
        ? await notifyWaitlistForLeague(league, 'posted')
        : previousStatus !== 'LIVE' && league.status === 'LIVE'
          ? await notifyWaitlistForLeague(league, 'started')
          : undefined;
    const capacityWaitlistNotification =
      (isPickupTournamentFormat(league.tournamentEventFormat)
        ? (league.maxPlayers ?? 14) > (previousMaxPlayers ?? 14)
        : league.maxTeams > previousMaxTeams)
        ? await notifyCapacityWaitlistForLeague(league)
        : undefined;
    res.json({ db, waitlistNotification, capacityWaitlistNotification });
  });

  app.delete('/api/leagues/:id', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can delete a league.' });
    }
    const lid = req.params.id;
    const teamIds = new Set(db.teams.filter((team) => team.leagueId === lid).map((team) => team.id));
    const playerIds = new Set(db.players.filter((player) => player.leagueId === lid).map((player) => player.id));
    const matchIds = new Set(db.matches.filter((match) => match.leagueId === lid).map((match) => match.id));
    const openingIds = new Set(
      (db.rosterOpenings || [])
        .filter((opening) => opening.leagueId === lid)
        .map((opening) => opening.id)
    );

    db.leagues = db.leagues.filter((l) => l.id !== lid);
    db.teams = db.teams.filter((t) => t.leagueId !== lid);
    db.players = db.players.filter((p) => p.leagueId !== lid);
    db.matches = db.matches.filter((m) => m.leagueId !== lid);
    db.transfers = db.transfers.filter(
      (entry) =>
        entry.leagueId !== lid &&
        !teamIds.has(entry.fromTeamId || '') &&
        !teamIds.has(entry.toTeamId || '') &&
        !teamIds.has(entry.borrowingTeamId || '') &&
        !teamIds.has(entry.lendingTeamId || '')
    );
    db.doneDeals = db.doneDeals.filter((entry) => entry.leagueId !== lid);
    db.waitlist = db.waitlist.filter((entry) => entry.leagueId !== lid);
    db.rides = db.rides.filter(
      (entry) =>
        entry.leagueId !== lid &&
        !playerIds.has(entry.riderPlayerId) &&
        !playerIds.has(entry.driverPlayerId || '')
    );
    db.teamMessages = db.teamMessages.filter((entry) => !teamIds.has(entry.teamId));
    db.directMessages = db.directMessages.filter(
      (entry) => !playerIds.has(entry.fromPlayerId) && !playerIds.has(entry.toPlayerId)
    );
    db.rsvps = db.rsvps.filter(
      (entry) =>
        !matchIds.has(entry.matchId) &&
        !teamIds.has(entry.teamId) &&
        !playerIds.has(entry.playerId)
    );
    db.polls = db.polls.filter(
      (entry) => entry.leagueId !== lid && !teamIds.has(entry.teamId)
    );
    const activeLeagueIds = new Set(db.leagues.map((league) => league.id));
    db.newsPosts = (db.newsPosts || []).map((entry) => {
      if (entry.leagueId === lid || entry.isGlobal || !activeLeagueIds.has(entry.leagueId)) {
        return { ...entry, isGlobal: true, teamId: '', teamName: 'Community' };
      }
      return entry;
    });
    db.opponentMessages = db.opponentMessages.filter((entry) => !matchIds.has(entry.matchId));
    db.subRequests = db.subRequests.filter(
      (entry) =>
        entry.leagueId !== lid &&
        !matchIds.has(entry.matchId) &&
        !teamIds.has(entry.teamId)
    );
    db.motmVotes = db.motmVotes.filter(
      (entry) =>
        !matchIds.has(entry.matchId) &&
        !teamIds.has(entry.teamId) &&
        !playerIds.has(entry.voterPlayerId) &&
        !playerIds.has(entry.nomineePlayerId)
    );
    db.teamInvites = db.teamInvites.filter(
      (entry) =>
        entry.leagueId !== lid &&
        !teamIds.has(entry.teamId) &&
        !openingIds.has(entry.rosterOpeningId || '') &&
        !playerIds.has(entry.invitedPlayerId || '') &&
        !playerIds.has(entry.invitedByPlayerId || '') &&
        !playerIds.has(entry.applicantPlayerId || '')
    );
    db.freeAgentInvites = db.freeAgentInvites.filter(
      (entry) =>
        entry.leagueId !== lid &&
        !teamIds.has(entry.inviterTeamId) &&
        !playerIds.has(entry.inviterPlayerId)
    );
    db.rosterOpenings = (db.rosterOpenings || []).filter(
      (entry) => entry.leagueId !== lid && !teamIds.has(entry.teamId)
    );
    db.pressConferences = (db.pressConferences || []).filter(
      (entry) => !matchIds.has(entry.matchId) && !teamIds.has(entry.teamId)
    );
    db.matchReactions = (db.matchReactions || []).filter(
      (entry) => !matchIds.has(entry.matchId) && !playerIds.has(entry.playerId)
    );
    db.teamAchievements = (db.teamAchievements || []).filter(
      (entry) =>
        entry.leagueId !== lid &&
        !teamIds.has(entry.teamId) &&
        !matchIds.has(entry.matchId || '')
    );
    db.mutedPlayerIds = db.mutedPlayerIds.filter((id) => !playerIds.has(id));
    db.championsCup.linkedLeagueIds = db.championsCup.linkedLeagueIds.filter((id) => id !== lid);
    db.championsCup.matches = db.championsCup.matches.filter(
      (match) => !teamIds.has(match.homeTeamId) && !teamIds.has(match.awayTeamId)
    );
    saveDatabase(db);
    res.json(db);
  });

  const parseScheduledMinutes = (value: string): number | null => {
    const parsed = value.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!parsed) return null;
    let hour = Number(parsed[1]);
    const minute = Number(parsed[2]);
    if (minute > 59) return null;
    const period = parsed[3]?.toUpperCase();
    if (period) {
      if (hour < 1 || hour > 12) return null;
      if (period === 'PM' && hour < 12) hour += 12;
      if (period === 'AM' && hour === 12) hour = 0;
    } else if (hour > 23) {
      return null;
    }
    return hour * 60 + minute;
  };
  const findVenueFieldConflict = (
    candidate: Match,
    excludingMatchId?: string,
    additionalMatches: Match[] = []
  ): Match | undefined => {
    if (candidate.status !== 'Scheduled' || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.scheduledDate)) {
      return undefined;
    }
    const candidateStart = parseScheduledMinutes(candidate.scheduledTime);
    if (candidateStart === null) return undefined;
    const candidateDuration =
      (candidate.firstHalfMins ?? 25) +
      (candidate.halftimeMins ?? 5) +
      (candidate.secondHalfMins ?? 25);
    const candidateVenueId =
      db.leagues.find((league) => league.id === candidate.leagueId)?.venueId || candidate.leagueId;
    return [...db.matches, ...additionalMatches].find((existing) => {
      if (
        existing.id === excludingMatchId ||
        existing.status !== 'Scheduled' ||
        existing.scheduleAlertStatus === 'Cancelled' ||
        existing.scheduledDate !== candidate.scheduledDate ||
        existing.fieldNumber.trim().toLowerCase() !== candidate.fieldNumber.trim().toLowerCase()
      ) {
        return false;
      }
      const existingVenueId =
        db.leagues.find((league) => league.id === existing.leagueId)?.venueId || existing.leagueId;
      if (existingVenueId !== candidateVenueId) return false;
      const existingStart = parseScheduledMinutes(existing.scheduledTime);
      if (existingStart === null) return false;
      const existingDuration =
        (existing.firstHalfMins ?? 25) +
        (existing.halftimeMins ?? 5) +
        (existing.secondHalfMins ?? 25);
      return (
        candidateStart < existingStart + existingDuration &&
        existingStart < candidateStart + candidateDuration
      );
    });
  };

  app.patch('/api/matches/:id', (req, res) => {
    const match = db.matches.find((m) => m.id === req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const updatedMatch = { ...match, ...req.body } as Match;
    if (
      typeof updatedMatch.fieldNumber !== 'string' ||
      !updatedMatch.fieldNumber.trim() ||
      typeof updatedMatch.scheduledDate !== 'string' ||
      typeof updatedMatch.scheduledTime !== 'string' ||
      parseScheduledMinutes(updatedMatch.scheduledTime) === null
    ) {
      return res.status(400).json({ error: 'Enter a valid field, date, and kickoff time.' });
    }
    const conflict = findVenueFieldConflict(updatedMatch, match.id);
    if (conflict) {
      return res.status(409).json({
        error: `That field is already booked for ${conflict.homeTeamName} vs ${conflict.awayTeamName} during this time.`,
      });
    }
    Object.assign(match, req.body);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/admin/matches/:id/schedule-alert', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required to send match alerts.' });
    }

    const match = db.matches.find((entry) => entry.id === req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    if (match.status !== 'Scheduled' || match.scheduleAlertStatus === 'Cancelled') {
      return res.status(409).json({ error: 'Only scheduled matches can be cancelled or delayed.' });
    }
    const action = req.body?.action as 'Cancelled' | 'Delayed' | undefined;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (action !== 'Cancelled' && action !== 'Delayed') {
      return res.status(400).json({ error: 'Choose whether to cancel or delay the match.' });
    }
    if (!message || message.length > 500) {
      return res.status(400).json({ error: 'Enter an alert message of 1 to 500 characters.' });
    }

    const updatedMatch = { ...match };
    if (action === 'Delayed') {
      const scheduledDate = req.body?.scheduledDate;
      const scheduledTime = req.body?.scheduledTime;
      const parsedScheduleDate =
        typeof scheduledDate === 'string' ? new Date(`${scheduledDate}T00:00:00Z`) : undefined;
      if (
        typeof scheduledDate !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) ||
        !parsedScheduleDate ||
        Number.isNaN(parsedScheduleDate.getTime()) ||
        parsedScheduleDate.toISOString().slice(0, 10) !== scheduledDate ||
        typeof scheduledTime !== 'string' ||
        parseScheduledMinutes(scheduledTime) === null
      ) {
        return res.status(400).json({ error: 'Enter the new match date and kickoff time.' });
      }
      updatedMatch.scheduledDate = scheduledDate;
      updatedMatch.scheduledTime = scheduledTime;
      if (typeof req.body?.fieldNumber === 'string' && req.body.fieldNumber.trim()) {
        updatedMatch.fieldNumber = req.body.fieldNumber.trim().slice(0, 60);
      }
      const conflict = findVenueFieldConflict(updatedMatch, match.id);
      if (conflict) {
        return res.status(409).json({
          error: `That field is already booked for ${conflict.homeTeamName} vs ${conflict.awayTeamName} during this time.`,
        });
      }
    }

    const teamIds = new Set([match.homeTeamId, match.awayTeamId]);
    const recipients = Array.from(
      new Set(
        db.players
          .filter(
            (player) =>
              teamIds.has(player.teamId) &&
              player.email.trim() &&
              (!player.registrationStatus || player.registrationStatus === 'Complete')
          )
          .map((player) => player.email.trim().toLowerCase())
      )
    );
    if (recipients.length > 0 && !isSmtpConfigured()) {
      return res.status(503).json({
        error: 'SMTP email is not configured. The schedule was not changed and no alert was sent.',
      });
    }

    Object.assign(match, {
      ...(action === 'Delayed'
        ? {
            scheduledDate: updatedMatch.scheduledDate,
            scheduledTime: updatedMatch.scheduledTime,
            fieldNumber: updatedMatch.fieldNumber,
          }
        : {}),
      scheduleAlertStatus: action,
      scheduleAlertMessage: message,
      scheduleAlertUpdatedAt: new Date().toISOString(),
    });
    saveDatabase(db);

    const subject =
      action === 'Cancelled'
        ? `Match cancelled: ${match.homeTeamName} vs ${match.awayTeamName}`
        : `Match delayed: ${match.homeTeamName} vs ${match.awayTeamName}`;
    const scheduleDetails =
      action === 'Delayed'
        ? `<p>New schedule: <strong>${escapeHtml(match.scheduledDate)} at ${escapeHtml(match.scheduledTime)}</strong>, ${escapeHtml(match.fieldNumber)}.</p>`
        : '<p>This match will not be played at its scheduled time.</p><p>Payment refunds are handled manually by the administrator.</p>';
    let delivered = 0;
    const failed: string[] = [];
    for (const to of recipients) {
      try {
        await sendAppEmail({
          to,
          subject,
          html: `<p>Important update for <strong>${escapeHtml(match.homeTeamName)} vs ${escapeHtml(match.awayTeamName)}</strong>.</p><p>${escapeHtml(message)}</p>${scheduleDetails}`,
        });
        delivered += 1;
      } catch (error) {
        console.error(`Match schedule alert failed for ${match.id} to ${to}.`, error);
        failed.push(to);
      }
    }
    const notification =
      failed.length === 0
        ? { delivered, failed: 0 }
        : { delivered, failed: failed.length, failedRecipients: failed };
    if (failed.length > 0) {
      return res.status(502).json({
        db,
        notification,
        error: `Schedule updated, but email delivery failed for ${failed.length} recipient(s).`,
      });
    }
    return res.json({ db, notification });
  });

  app.patch('/api/teams/:id', (req, res) => {
    const team = db.teams.find((t) => t.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found' });
    const protectedFields = [
      'amountPaid',
      'captainAccountId',
      'captainPaymentIntentId',
      'captainRefundedAmount',
      'captainRegistrationSessionId',
      'captainSetupSessionId',
      'isConfirmed',
      'registrationCompletedAt',
      'registrationStatus',
      'registrationPaymentsRequireStripe',
      'seasonFeeSettled',
      'standbyWaitlist',
      'stripeCustomerId',
      'stripePaymentMethodId',
      'totalFee',
    ];
    if (protectedFields.some((field) => Object.prototype.hasOwnProperty.call(req.body, field))) {
      return res.status(403).json({ error: 'Payment and roster-confirmation fields cannot be edited directly.' });
    }
    Object.assign(team, req.body);
    saveDatabase(db);
    res.json(db);
  });

  app.delete('/api/admin/teams/:id', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can delete a team.' });
    }

    const team = db.teams.find((entry) => entry.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found.' });

    const teamId = team.id;
    const playerIds = new Set(
      db.players.filter((player) => player.teamId === teamId).map((player) => player.id)
    );
    const matchIds = new Set(
      db.matches
        .filter((match) => match.homeTeamId === teamId || match.awayTeamId === teamId)
        .map((match) => match.id)
    );
    const openingIds = new Set(
      (db.rosterOpenings || [])
        .filter((opening) => opening.teamId === teamId)
        .map((opening) => opening.id)
    );

    db.teams = db.teams.filter((entry) => entry.id !== teamId);
    db.players = db.players.filter((entry) => entry.teamId !== teamId);
    db.matches = db.matches.filter((entry) => !matchIds.has(entry.id));
    db.transfers = db.transfers.filter(
      (entry) =>
        entry.fromTeamId !== teamId &&
        entry.toTeamId !== teamId &&
        entry.borrowingTeamId !== teamId &&
        entry.lendingTeamId !== teamId
    );
    db.teamMessages = db.teamMessages.filter((entry) => entry.teamId !== teamId);
    db.directMessages = db.directMessages.filter(
      (entry) => !playerIds.has(entry.fromPlayerId) && !playerIds.has(entry.toPlayerId)
    );
    db.rides = db.rides.filter(
      (entry) => !playerIds.has(entry.riderPlayerId) && !playerIds.has(entry.driverPlayerId || '')
    );
    db.rsvps = db.rsvps.filter(
      (entry) =>
        entry.teamId !== teamId &&
        !matchIds.has(entry.matchId) &&
        !playerIds.has(entry.playerId)
    );
    db.polls = db.polls.filter((entry) => entry.teamId !== teamId);
    db.opponentMessages = db.opponentMessages.filter((entry) => !matchIds.has(entry.matchId));
    db.subRequests = db.subRequests.filter(
      (entry) => entry.teamId !== teamId && !matchIds.has(entry.matchId)
    );
    db.motmVotes = db.motmVotes.filter(
      (entry) =>
        entry.teamId !== teamId &&
        !matchIds.has(entry.matchId) &&
        !playerIds.has(entry.voterPlayerId) &&
        !playerIds.has(entry.nomineePlayerId)
    );
    db.teamInvites = db.teamInvites.filter(
      (entry) =>
        entry.teamId !== teamId &&
        !openingIds.has(entry.rosterOpeningId || '') &&
        !playerIds.has(entry.invitedPlayerId || '') &&
        !playerIds.has(entry.invitedByPlayerId || '') &&
        !playerIds.has(entry.applicantPlayerId || '')
    );
    db.freeAgentInvites = db.freeAgentInvites.filter(
      (entry) => entry.inviterTeamId !== teamId && !playerIds.has(entry.inviterPlayerId)
    );
    db.rosterOpenings = (db.rosterOpenings || []).filter(
      (entry) => entry.teamId !== teamId
    );
    db.pressConferences = (db.pressConferences || []).filter(
      (entry) => entry.teamId !== teamId && !matchIds.has(entry.matchId)
    );
    db.matchReactions = (db.matchReactions || []).filter(
      (entry) => !matchIds.has(entry.matchId) && !playerIds.has(entry.playerId)
    );
    db.teamAchievements = (db.teamAchievements || []).filter(
      (entry) => entry.teamId !== teamId && !matchIds.has(entry.matchId || '')
    );
    db.newsPosts = (db.newsPosts || []).map((entry) =>
      entry.teamId === teamId
        ? { ...entry, isGlobal: true, teamId: '', teamName: 'Community' }
        : entry
    );
    db.mutedPlayerIds = db.mutedPlayerIds.filter((id) => !playerIds.has(id));
    db.championsCup.matches = db.championsCup.matches.filter(
      (entry) => entry.homeTeamId !== teamId && entry.awayTeamId !== teamId
    );

    saveDatabase(db);
    res.json({ db, deletedTeam: team });
  });

  // 1-Click Duplicate League
  app.post('/api/leagues/:id/duplicate', (req, res) => {
    const src = db.leagues.find((l) => l.id === req.params.id);
    if (!src) return res.status(404).json({ error: 'League not found' });
    const clone: League = {
      ...src,
      id: uid('lg'),
      name: `${src.name} (Copy)`,
      status: 'TESTING',
      currentWeek: 1,
      isPlayoffsActive: false,
      rosterLocked: false,
      startDate: 'Kickoff Date TBD',
      prizeTiers: src.prizeTiers.map((pt) => ({ ...pt })),
    };
    db.leagues.push(clone);
    if (clone.division === 'Co-Ed' && !db.championsCup.linkedLeagueIds.includes(clone.id)) {
      db.championsCup.linkedLeagueIds.push(clone.id);
    }
    saveDatabase(db);
    res.json(db);
  });

  // Generate Schedule (Randomized Field Assignment Per Game + 25m / 5m / 25m Match Clock)
  app.post('/api/leagues/:id/generate-schedule', (req, res) => {
    const league = db.leagues.find((l) => l.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found' });
    const competitionStructure = league.competitionStructure ?? (league.leagueType === 'Tournament' ? 'knockout-only' : 'league-only');
    if (competitionStructure === 'knockout-only') {
      return res.status(400).json({ error: 'This competition has no league phase. Generate its knockout bracket instead.' });
    }
    const registeredTeams = db.teams.filter((team) => team.leagueId === league.id);
    const leagueTeams = registeredTeams.filter((team) => team.isConfirmed !== false);
    if (leagueTeams.length < 2) {
      return res.status(400).json({
        error: registeredTeams.length < 2
          ? `At least 2 teams must register before generating fixtures (currently ${registeredTeams.length}). The competition can be created with no teams; add teams when ready.`
          : `Only ${leagueTeams.length} of ${registeredTeams.length} registered teams meet the minimum roster requirement (${league.minPlayersToConfirm || 1} players); at least 2 confirmed teams are required.`,
      });
    }
    const venue = db.venues.find((v) => v.id === league.venueId) || db.venues[0];
    const fieldPool = venue?.fields?.length ? venue.fields : ['Turf 1'];
    const existingWeeks = db.matches
      .filter((m) => m.leagueId === league.id && (m.stage === 'Regular' || m.stage === 'Group'))
      .map((m) => m.week);
    const nextWeek = (existingWeeks.length > 0 ? Math.max(...existingWeeks) : 0) + 1;
    if (nextWeek > league.gameWeeks) {
      return res.status(409).json({ error: 'All configured league-phase weeks already have fixtures.' });
    }

    const parseWindowStartMins = (win?: string): number => {
      const m = (win || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
      if (!m) return 15 * 60; // Default 3:00 PM
      let h = Number(m[1]);
      const min = Number(m[2]);
      const mer = m[3]?.toUpperCase();
      if (mer === 'PM' && h < 12) h += 12;
      if (mer === 'AM' && h === 12) h = 0;
      return h * 60 + min;
    };

    const formatTime12 = (mins: number): string => {
      const dayMins = ((mins % (24 * 60)) + 24 * 60) % (24 * 60);
      const h24 = Math.floor(dayMins / 60);
      const mm = String(dayMins % 60).padStart(2, '0');
      const period = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      return `${h12}:${mm} ${period}`;
    };

    const firstHalfMins = 25;
    const halftimeMins = 5;
    const secondHalfMins = 25;
    const totalMatchMins = firstHalfMins + halftimeMins + secondHalfMins; // 55 mins
    const baseStartMins = parseWindowStartMins(league.matchTimeWindow);
    const fieldSlotCounter: Record<string, number> = {};

    const tournamentDate = league.leagueType === 'Tournament'
      ? getTournamentEventDate(league, nextWeek) ||
        addDaysToIsoDate(league.startDate, (nextWeek - 1) * 7)
      : undefined;
    const dateStr =
      tournamentDate ||
      (league.status === 'TESTING'
        ? 'Kickoff Date TBD'
        : /^\d{4}-\d{2}-\d{2}$/.test(league.startDate)
          ? addDaysToIsoDate(league.startDate, (nextWeek - 1) * 7) ||
            new Date(Date.now() + nextWeek * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
          : new Date(Date.now() + nextWeek * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
    const repeatedTournamentSessions = league.leagueType === 'Tournament'
      ? Array.from({ length: Math.max(0, nextWeek - 1) }, (_, index) =>
          getTournamentEventDate(league, index + 1)
        )
          .filter((date) => date === dateStr).length
      : 0;
    const tournamentSessionOffset =
      repeatedTournamentSessions * Math.ceil(Math.floor(leagueTeams.length / 2) / fieldPool.length) * 60;

    let pairings: Array<[Team, Team]> = [];
    if (league.leagueType === 'Tournament') {
      const rotation: Array<Team | null> = [...leagueTeams];
      if (rotation.length % 2 !== 0) rotation.push(null);
      const roundCount = rotation.length - 1;
      const targetRound = (nextWeek - 1) % roundCount;
      for (let round = 0; round <= targetRound; round += 1) {
        pairings = [];
        for (let index = 0; index < rotation.length / 2; index += 1) {
          const first = rotation[index];
          const second = rotation[rotation.length - 1 - index];
          if (first && second) {
            pairings.push(round % 2 === 0 ? [first, second] : [second, first]);
          }
        }
        const lastTeam = rotation.pop();
        if (lastTeam !== undefined) rotation.splice(1, 0, lastTeam);
      }
    } else {
      const buildRound = (roundIndex: number): Array<[Team, Team]> => {
        const rotation: Array<Team | null> = [...leagueTeams];
        if (rotation.length % 2 !== 0) rotation.push(null);
        const roundCount = rotation.length - 1;
        const targetRound = roundIndex % roundCount;
        for (let round = 0; round < targetRound; round += 1) {
          const lastTeam = rotation.pop();
          if (lastTeam !== undefined) rotation.splice(1, 0, lastTeam);
        }
        const roundPairings: Array<[Team, Team]> = [];
        for (let index = 0; index < rotation.length / 2; index += 1) {
          const first = rotation[index];
          const second = rotation[rotation.length - 1 - index];
          if (first && second) {
            roundPairings.push(targetRound % 2 === 0 ? [first, second] : [second, first]);
          }
        }
        return roundPairings;
      };
      const roundsPerWeek = league.gamesPerWeek === 2 ? 2 : 1;
      for (let roundOffset = 0; roundOffset < roundsPerWeek; roundOffset += 1) {
        pairings.push(...buildRound((nextWeek - 1) * roundsPerWeek + roundOffset));
      }
    }

    const generatedMatches: Match[] = [];
    for (const [pairingIndex, [home, away]] of pairings.entries()) {
      // Assign fields and sequence kickoff slots independently on each field.
      const chosenField = league.leagueType === 'Tournament'
        ? fieldPool[pairingIndex % fieldPool.length] || 'Turf 1'
        : fieldPool[Math.floor(Math.random() * fieldPool.length)] || 'Turf 1';
      let slotIdx = fieldSlotCounter[chosenField] ?? 0;
      let kickoffMins = baseStartMins + tournamentSessionOffset + slotIdx * 60;
      let generatedMatch: Match = {
        id: uid('m'),
        leagueId: league.id,
        week: nextWeek,
        stage: league.leagueType === 'Tournament' ? 'Group' : 'Regular',
        homeTeamId: home.id,
        awayTeamId: away.id,
        homeTeamName: home.name,
        awayTeamName: away.name,
        fieldNumber: chosenField,
        scheduledDate: dateStr,
        scheduledTime: formatTime12(kickoffMins),
        firstHalfMins,
        halftimeMins,
        secondHalfMins,
        endTime: formatTime12(kickoffMins + totalMatchMins),
        status: 'Scheduled',
        homeScore: null,
        awayScore: null,
        events: [],
        loanAppearancePlayerIds: [],
      };
      while (
        kickoffMins + totalMatchMins <= 24 * 60 &&
        findVenueFieldConflict(generatedMatch, undefined, generatedMatches)
      ) {
        slotIdx += 1;
        kickoffMins = baseStartMins + tournamentSessionOffset + slotIdx * 60;
        generatedMatch = {
          ...generatedMatch,
          scheduledTime: formatTime12(kickoffMins),
          endTime: formatTime12(kickoffMins + totalMatchMins),
        };
      }
      if (kickoffMins + totalMatchMins > 24 * 60) {
        return res.status(409).json({
          error: `No unbooked time remains on ${chosenField} for ${dateStr}. Adjust the venue schedule and try again.`,
        });
      }
      fieldSlotCounter[chosenField] = slotIdx + 1;
      generatedMatches.push(generatedMatch);
    }
    db.matches.push(...generatedMatches);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/leagues/:id/generate-knockout', (req, res) => {
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const structure = league.competitionStructure ?? (league.leagueType === 'Tournament' ? 'knockout-only' : 'league-only');
    if (structure === 'league-only') {
      return res.status(400).json({ error: 'This competition is configured without a knockout phase.' });
    }
    if (db.matches.some((match) => match.leagueId === league.id && !['Regular', 'Group'].includes(match.stage))) {
      return res.status(409).json({ error: 'The knockout bracket has already been generated.' });
    }

    const teamCount = league.knockoutTeamCount ?? 4;
    if (!Number.isInteger(teamCount) || teamCount < 2 || teamCount > 128 || teamCount > league.maxTeams) {
      return res.status(400).json({ error: 'Configure a valid knockout team count within the competition capacity first.' });
    }
    const leaguePhaseMatches = db.matches.filter(
      (match) =>
        match.leagueId === league.id &&
        (match.stage === 'Regular' || match.stage === 'Group')
    );
    if (structure === 'league-and-knockout') {
      const generatedWeeks = new Set(leaguePhaseMatches.map((match) => match.week));
      const missingWeek = Array.from({ length: league.gameWeeks }, (_, index) => index + 1)
        .find((week) => !generatedWeeks.has(week));
      if (missingWeek !== undefined) {
        return res.status(409).json({ error: `Generate league-phase fixtures for all weeks before starting knockouts. Week ${missingWeek} is missing.` });
      }
      if (leaguePhaseMatches.some((match) => match.status !== 'Final')) {
        return res.status(409).json({ error: 'Every league-phase match must be finalized before generating the knockout bracket.' });
      }
    }

    const confirmedTeams = db.teams.filter(
      (team) => team.leagueId === league.id && team.isConfirmed !== false
    );
    const rankedTeams = structure === 'league-and-knockout'
      ? computeServerStandings(league.id, db)
          .map((standing) => confirmedTeams.find((team) => team.id === standing.teamId))
          .filter((team): team is Team => Boolean(team))
      : [...confirmedTeams].sort((a, b) => a.name.localeCompare(b.name));
    if (rankedTeams.length < teamCount) {
      return res.status(400).json({ error: `At least ${teamCount} confirmed teams are required to generate this bracket.` });
    }

    const seedOrderBySize: Record<number, number[]> = {
      2: [1, 2],
      4: [1, 4, 2, 3],
      8: [1, 8, 4, 5, 3, 6, 2, 7],
    };
    const seedOrderForSize = (size: number): number[] => {
      if (seedOrderBySize[size]) return seedOrderBySize[size];
      let seeds = [1, 2];
      while (seeds.length < size) {
        const nextSize = seeds.length * 2;
        seeds = seeds.flatMap((seed) => [seed, nextSize + 1 - seed]);
      }
      return seeds;
    };
    const stageForMatchCount = (matchCount: number): Match['stage'] => {
      if (matchCount === 1) return 'Final';
      if (matchCount === 2) return 'Semifinal';
      if (matchCount === 4) return 'Quarterfinal';
      if (matchCount === 8) return 'RoundOf16';
      if (matchCount === 16) return 'RoundOf32';
      if (matchCount === 32) return 'RoundOf64';
      return 'RoundOf128';
    };
    const roundLabels: Partial<Record<Match['stage'], string>> = {
      Preliminary: 'PR',
      RoundOf128: 'R128',
      RoundOf64: 'R64',
      RoundOf32: 'R32',
      RoundOf16: 'R16',
      Quarterfinal: 'QF',
      Semifinal: 'SF',
      Final: 'FINAL',
    };
    const venue = db.venues.find((entry) => entry.id === league.venueId) || db.venues[0];
    const fieldPool = venue?.fields?.length ? venue.fields : ['Turf 1'];
    const fieldSlotCounter: Record<string, number> = {};
    const timeMatch = (league.matchTimeWindow || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    let startMinutes = timeMatch ? Number(timeMatch[1]) * 60 + Number(timeMatch[2]) : 15 * 60;
    if (timeMatch?.[3]?.toUpperCase() === 'PM' && Number(timeMatch[1]) < 12) startMinutes += 12 * 60;
    if (timeMatch?.[3]?.toUpperCase() === 'AM' && Number(timeMatch[1]) === 12) startMinutes = Number(timeMatch[2]);
    const formatTime = (minutes: number): string => {
      const hour = Math.floor(minutes / 60) % 24;
      const minute = String(minutes % 60).padStart(2, '0');
      return `${hour % 12 || 12}:${minute} ${hour >= 12 ? 'PM' : 'AM'}`;
    };
    const rounds: Match[][] = [];
    const firstKnockoutWeek = structure === 'league-and-knockout' ? league.gameWeeks + 1 : 1;
    type BracketEntry = { team?: Team; sourceMatch?: Match };
    const createRound = (
      entries: BracketEntry[],
      stage: Match['stage'],
      week: number
    ): Match[] => {
      const matches: Match[] = [];
      for (let matchIndex = 0; matchIndex < entries.length; matchIndex += 2) {
        const id = uid('m');
        const homeEntry = entries[matchIndex];
        const awayEntry = entries[matchIndex + 1];
        const bracketSlot = stage === 'Final' ? 'FINAL' : `${roundLabels[stage] || 'R'}${Math.floor(matchIndex / 2) + 1}`;
        const fieldNumber = fieldPool[matches.length % fieldPool.length] || 'Turf 1';
        const slotIdx = fieldSlotCounter[fieldNumber] ?? 0;
        fieldSlotCounter[fieldNumber] = slotIdx + 1;
        const kickoffMins = startMinutes + slotIdx * 60;
        const tournamentDate =
          league.leagueType === 'Tournament'
            ? getTournamentEventDate(league, week) ||
              addDaysToIsoDate(league.startDate, (week - 1) * 7)
            : undefined;
        const scheduledDate =
          tournamentDate ||
          (league.status === 'TESTING'
            ? 'Kickoff Date TBD'
            : new Date(Date.now() + (week - 1) * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
        const match: Match = {
          id,
          leagueId: league.id,
          week,
          stage,
          bracketSlot,
          homeTeamId: homeEntry.team?.id ?? `pending:${id}:home`,
          awayTeamId: awayEntry.team?.id ?? `pending:${id}:away`,
          homeTeamName:
            homeEntry.team?.name ??
            (homeEntry.sourceMatch ? `Winner ${homeEntry.sourceMatch.bracketSlot}` : 'TBD'),
          awayTeamName:
            awayEntry.team?.name ??
            (awayEntry.sourceMatch ? `Winner ${awayEntry.sourceMatch.bracketSlot}` : 'TBD'),
          fieldNumber,
          scheduledDate,
          scheduledTime: formatTime(kickoffMins),
          firstHalfMins: 25,
          halftimeMins: 5,
          secondHalfMins: 25,
          endTime: formatTime(kickoffMins + 55),
          status: 'Scheduled',
          homeScore: null,
          awayScore: null,
          events: [],
          loanAppearancePlayerIds: [],
        };
        if (homeEntry.sourceMatch) {
          homeEntry.sourceMatch.winnerAdvancesToMatchId = id;
          homeEntry.sourceMatch.winnerAdvancesToSide = 'home';
        }
        if (awayEntry.sourceMatch) {
          awayEntry.sourceMatch.winnerAdvancesToMatchId = id;
          awayEntry.sourceMatch.winnerAdvancesToSide = 'away';
        }
        matches.push(match);
      }
      return matches;
    };

    const bracketBaseSize = 2 ** Math.floor(Math.log2(teamCount));
    const preliminaryMatchCount = teamCount - bracketBaseSize;
    const byeTeamCount = teamCount - preliminaryMatchCount * 2;
    const preliminaryTeams = preliminaryMatchCount > 0
      ? rankedTeams.slice(byeTeamCount)
      : [];
    if (preliminaryMatchCount > 0) {
      const preliminaryTeamOrder = Array.from({ length: preliminaryMatchCount }, (_, index) => [
        preliminaryTeams[index],
        preliminaryTeams[preliminaryTeams.length - index - 1],
      ]).flat();
      const preliminaryMatches = createRound(
        preliminaryTeamOrder.map((team) => ({ team })),
        'Preliminary',
        firstKnockoutWeek
      );
      rounds.push(preliminaryMatches);
    }
    const preliminaryMatches = rounds[0] || [];
    const bracketEntriesBySeed: BracketEntry[] = Array.from({ length: bracketBaseSize }, (_, index) => {
      const seed = index + 1;
      if (seed <= byeTeamCount) return { team: rankedTeams[seed - 1] };
      return { sourceMatch: preliminaryMatches[seed - byeTeamCount - 1] };
    });
    const openingEntries = seedOrderForSize(bracketBaseSize)
      .map((seed) => bracketEntriesBySeed[seed - 1]);

    let week = firstKnockoutWeek + (preliminaryMatchCount > 0 ? 1 : 0);
    let currentRound = createRound(openingEntries, stageForMatchCount(bracketBaseSize / 2), week);
    rounds.push(currentRound);
    while (currentRound.length > 1) {
      const nextEntries = currentRound.map((sourceMatch) => ({ sourceMatch }));
      week += 1;
      currentRound = createRound(nextEntries, stageForMatchCount(Math.ceil(nextEntries.length / 2)), week);
      rounds.push(currentRound);
    }
    db.matches.push(...rounds.flat());
    league.totalWeeks = competitionTotalWeeks(
      structure,
      league.gameWeeks,
      teamCount
    );
    saveDatabase(db);
    return res.json(db);
  });

  // Early-Bird Waitlist
  app.post('/api/waitlist', (req, res) => {
    const { leagueId, name, email, entryType, position } = req.body as {
      leagueId?: string;
      name?: string;
      email?: string;
      entryType?: 'Team Captain' | 'Solo Player';
      position?: Player['position'];
    };
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      (leagueId !== undefined && typeof leagueId !== 'string') ||
      (entryType !== undefined && entryType !== 'Team Captain' && entryType !== 'Solo Player') ||
      (position !== undefined && !['GK', 'DEF', 'MID', 'FWD'].includes(position))
    ) {
      return res.status(400).json({ error: 'Enter your name, a valid email address, and a valid waitlist type.' });
    }
    const targetLeague = leagueId
      ? db.leagues.find((league) => league.id === leagueId)
      : undefined;
    if (leagueId && !targetLeague) {
      return res.status(404).json({ error: 'The selected league was not found.' });
    }
    if (
      targetLeague?.registrationAudience === 'free-agents-only' &&
      entryType === 'Team Captain'
    ) {
      return res.status(409).json({ error: 'This event waitlist is open to free agents only.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (
      targetLeague &&
      db.players.some(
        (player) =>
          player.leagueId === targetLeague.id &&
          !player.registrationCancelledAt &&
          !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
          player.email.trim().toLowerCase() === normalizedEmail
      )
    ) {
      return res.status(409).json({ error: 'You are already registered for this competition.' });
    }
    const waitlistEntryType: WaitlistEntry['entryType'] =
      isPickupTournamentFormat(targetLeague?.tournamentEventFormat) ? 'Solo Player' : entryType || 'Solo Player';
    const waitlistPosition =
      isPickupTournamentFormat(targetLeague?.tournamentEventFormat)
        ? position || 'MID'
        : undefined;
    const hasCapacityWaitlist = Boolean(
      targetLeague &&
        (isPickupTournamentFormat(targetLeague.tournamentEventFormat)
          ? pickupCapacityReached(targetLeague, waitlistPosition)
          : teamCapacityCount(targetLeague.id) >= Math.max(0, targetLeague.maxTeams))
    );
    if (
      db.waitlist.some(
        (entry) =>
          entry.leagueId === (targetLeague?.id || '') &&
          entry.email.trim().toLowerCase() === normalizedEmail &&
          entry.kind === (hasCapacityWaitlist ? 'capacity' : 'interest') &&
          entry.status !== 'registered'
      )
    ) {
      return res.status(409).json({ error: 'This email is already on the waitlist for this competition.' });
    }
    db.waitlist.unshift({
      id: uid('wl'),
      leagueId: targetLeague?.id || '',
      name: name.trim(),
      email: normalizedEmail,
      entryType: waitlistEntryType,
      kind: hasCapacityWaitlist ? 'capacity' : 'interest',
      status: hasCapacityWaitlist ? 'waiting' : undefined,
      position: waitlistPosition,
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json({
      db,
      waitlist: {
        kind: hasCapacityWaitlist ? 'capacity' : 'interest',
        entryType: waitlistEntryType,
      },
    });
  });

  app.post('/api/register/team', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const {
      leagueId,
      teamName,
      captainName,
      captainEmail,
      captainDateOfBirth,
      position,
      gender,
      kitColor,
      paymentMode,
      splitTargetPlayers,
      promoCode,
      waiverSigned,
      waiverSignatureName,
      safetyAcknowledged,
      rosterInvites = [],
    } = req.body as {
      leagueId: string;
      teamName: string;
      captainName: string;
      captainEmail: string;
      captainDateOfBirth: string;
      position: Player['position'];
      gender?: Player['gender'];
      kitColor: string;
      paymentMode: 'full' | 'split';
      splitTargetPlayers: number;
      promoCode?: string;
      waiverSigned: boolean;
      waiverSignatureName: string;
      safetyAcknowledged: boolean;
      rosterInvites?: Array<{
        name: string;
        email: string;
        dateOfBirth: string;
        gender: Player['gender'];
        position: Player['position'];
      }>;
    };

    const league = db.leagues.find((entry) => entry.id === leagueId);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    if (league.status === 'DRAFT') {
      return res.status(409).json({ error: 'This competition is still a draft and is not open for registration.' });
    }
    const existingRegistration = db.players.find(
      (player) =>
        player.leagueId === league.id &&
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
        player.email.trim().toLowerCase() === identity.email
    );
    if (existingRegistration) {
      return res.status(409).json({
        error:
          existingRegistration.registrationStatus === 'Complete'
            ? 'You are already registered for this competition.'
            : 'A registration for this competition is already in progress. Continue from your account dashboard.',
      });
    }
    if (league.registrationAudience === 'free-agents-only') {
      return res.status(409).json({ error: 'This event is open to free-agent registrations only.' });
    }
    if (!teamName?.trim() || !captainName?.trim() || !captainEmail?.trim()) {
      return res.status(400).json({ error: 'Team name, captain name, and verified captain email are required.' });
    }
    if (captainEmail.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Captain email must match the verified email on your account.' });
    }
    if (!isEligibleAdultBirthDate(captainDateOfBirth)) {
      return res.status(400).json({ error: 'Team captains must be 18 or older. Enter a valid date of birth.' });
    }
    const divCheck = checkDivisionGenderEligibility(league.division, gender || 'Male');
    if (!divCheck.allowed) return res.status(400).json({ error: divCheck.reason });
    if (!waiverSigned || !waiverSignatureName?.trim()) {
      return res.status(400).json({ error: 'Digital liability waiver signature is required.' });
    }
    if (safetyAcknowledged !== true) {
      return res.status(400).json({ error: 'Acknowledge the game safety notice before registering.' });
    }
    if (!Array.isArray(rosterInvites)) {
      return res.status(400).json({ error: 'Roster invitations must be a list.' });
    }
    const maxRoster = Math.max(1, league.rosterMaxCap || 11);
    const targetPlayers = Math.min(
      maxRoster,
      Math.max(1, league.minPlayersToConfirm || 1, Math.floor(Number(splitTargetPlayers) || 10))
    );
    if (rosterInvites.length > Math.min(maxRoster - 1, targetPlayers - 1)) {
      return res.status(400).json({ error: 'Reduce the invite list to fit the selected squad size and league roster cap.' });
    }
    const normalizedInvites = rosterInvites.map((invite) => ({
      name: String(invite.name || '').trim(),
      email: String(invite.email || '').trim().toLowerCase(),
      dateOfBirth: String(invite.dateOfBirth || ''),
      gender: invite.gender === 'Female' ? 'Female' as const : 'Male' as const,
      position: (['GK', 'DEF', 'MID', 'FWD'].includes(invite.position) ? invite.position : 'MID') as Player['position'],
    }));
    if (
      normalizedInvites.some(
        (invite) =>
          !invite.name ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email) ||
          !isEligibleAdultBirthDate(invite.dateOfBirth) ||
          invite.email === identity.email
      )
    ) {
      return res.status(400).json({ error: 'Each invited player needs a name, valid email, and date of birth confirming they are 18 or older.' });
    }
    if (new Set(normalizedInvites.map((invite) => invite.email)).size !== normalizedInvites.length) {
      return res.status(400).json({ error: 'Each invited player must have a unique email address.' });
    }
    if (
      normalizedInvites.some((invite) =>
        db.players.some(
          (player) =>
            player.leagueId === league.id &&
            !player.registrationCancelledAt &&
            !db.teams.find((entry) => entry.id === player.teamId)?.registrationUnavailable &&
            player.email.trim().toLowerCase() === invite.email
        )
      )
    ) {
      return res.status(409).json({ error: 'An invited email is already registered in this competition.' });
    }
    if (normalizedInvites.length > 0 && !isSmtpConfigured()) {
      return res.status(503).json({ error: 'Invitation email delivery is not configured. Set the SMTP environment variables.' });
    }
    const existingCount = teamCapacityCount(leagueId);
    if (existingCount >= league.maxTeams) {
      const categoryLabel = {
        pickup: 'pickup',
        event: 'event',
        tournament: 'tournament',
        league: 'league',
      }[competitionCategory(league)];
      return res.status(409).json({
        error: `This ${categoryLabel} is no longer available. Please choose another ${categoryLabel}.`,
        canJoinWaitlist: true,
      });
    }
    if (league.ownerUserId) {
      const capacityError = hostCapacityErrorForAddition(league.ownerUserId, {
        events: 0,
        teams: 1,
        players: 1 + normalizedInvites.length,
      });
      if (capacityError) return res.status(409).json({ error: capacityError });
    }

    let discount = 0;
    if (promoCode?.trim()) {
      const promo = db.promoCodes.find(
        (entry) => entry.active && entry.code.toLowerCase() === promoCode.trim().toLowerCase()
      );
      if (promo) {
        discount =
          promo.discountPercent !== undefined
            ? Math.round(league.entryFeeTeam * promo.discountPercent) / 100
            : Math.min(league.entryFeeTeam, promo.discountAmount || 0);
      }
    }
    const totalFee = Math.max(0, league.entryFeeTeam - discount);
    const paymentClient = totalFee > 0 ? requireStripe(res) : undefined;
    if (totalFee > 0 && !paymentClient) return;
    const teamId = uid('tm');
    const captainId = uid('pl');
    const nowIso = new Date().toISOString();
    const newTeam: Team = {
      id: teamId,
      leagueId,
      name: teamName.trim(),
      tag: teamName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'PFC',
      captainId,
      captainName: captainName.trim(),
      kitColor: kitColor || '#10B981',
      kitColorName: 'Custom',
      awayKitColor: '#FFFFFF',
      awayKitColorName: 'Away White',
      badgeStyle: 'Shield',
      bio: `${teamName.trim()} — Competing in ${league.name}`,
      rosterLimit: maxRoster,
      rosterRevision: 0,
      rosterChemistrySince: nowIso,
      seasonObjectiveTitle: 'Build Momentum',
      seasonObjectiveDescription: 'Earn at least one point with a draw or win.',
      standbyWaitlist: [],
      splitPayCode:
        teamName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4) +
        Math.floor(10 + Math.random() * 89),
      splitTargetPlayers: targetPlayers,
      totalFee,
      amountPaid: 0,
      paymentMode: paymentMode === 'full' ? 'full' : 'split',
      registrationPaymentsRequireStripe: totalFee > 0,
      isConfirmed: false,
      seasonFeeSettled: totalFee === 0,
      captainAccountId: identity.userId,
      registrationStatus: totalFee === 0 ? 'Complete' : 'Pending Payment',
      registrationCompletedAt: totalFee === 0 ? nowIso : undefined,
    };
    const newCaptain: Player = {
      id: captainId,
      name: captainName.trim(),
      email: identity.email,
      dateOfBirth: captainDateOfBirth,
      teamId,
      leagueId,
      position: position || 'MID',
      gender: gender || 'Male',
      jerseyNumber: 10,
      skillRating: league.skillLevel,
      isCaptain: true,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: nowIso,
      lastMarketActionAt: nowIso,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: true,
      waiverSignedAt: nowIso,
      waiverSignatureName: waiverSignatureName.trim(),
      safetyAcknowledgedAt: nowIso,
      safetyAcknowledgementVersion: REGISTRATION_SAFETY_ACKNOWLEDGEMENT_VERSION,
      registrationPaidAmount: 0,
      registrationStatus: totalFee === 0 ? 'Complete' : 'Pending Payment',
      registrationCompletedAt: totalFee === 0 ? nowIso : undefined,
    };
    const validationRoster: Player[] = [newCaptain];
    for (const invite of normalizedInvites) {
      const evaluation = evaluateTeamRosterAddition(newTeam, league, validationRoster, invite.gender);
      if (!evaluation.allowed) return res.status(400).json({ error: evaluation.reason });
      if (evaluation.shouldAutoFlipTo4M7F) {
        newTeam.customMaleCap = 4;
        newTeam.customFemaleCap = 7;
        newTeam.autoFlippedCoEd = true;
      }
      validationRoster.push({
        ...newCaptain,
        id: uid('pending'),
        name: invite.name,
        email: invite.email,
        dateOfBirth: invite.dateOfBirth,
        gender: invite.gender,
        position: invite.position,
      });
    }

    let stripeCustomerId: string | undefined;
    let captainRegistrationSessionId: string | undefined;
    let checkoutUrl: string | null = null;
    try {
      if (totalFee > 0 && paymentClient) {
        const customer = await paymentClient.customers.create({
          email: identity.email,
          name: captainName.trim(),
          metadata: { teamId, leagueId, captainAccountId: identity.userId },
        });
        stripeCustomerId = customer.id;
        const captainPaymentDue =
          paymentMode === 'full'
            ? totalFee
            : Math.min(
                totalFee,
                Math.round((totalFee / Math.max(1, targetPlayers)) * 100) / 100
              );
        const routing = await registrationPaymentRouting(league, captainPaymentDue);
        const registrationSession = await paymentClient.checkout.sessions.create({
          mode: 'payment',
          customer: customer.id,
          allowed_payment_method_types: ['card'],
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
                unit_amount: Math.round(captainPaymentDue * 100),
                product_data: { name: `${teamName.trim()} registration payment` },
              },
            },
          ],
          payment_intent_data: {
            ...routing.paymentIntentData,
            capture_method: 'automatic',
            setup_future_usage: 'off_session',
            metadata: {
              purpose: 'team_captain_registration_payment',
              teamId,
              captainId,
              captainAccountId: identity.userId,
              ...routing.metadata,
            },
          },
          metadata: {
            purpose: 'team_captain_registration_payment',
            teamId,
            captainId,
            captainAccountId: identity.userId,
            ...routing.metadata,
          },
          success_url: `${appBaseUrl()}/programs?registrationPayment=success&registrationTeamId=${encodeURIComponent(teamId)}`,
          cancel_url: `${appBaseUrl()}/programs?registrationPayment=cancelled`,
        });
        if (!registrationSession.url) throw new Error('Stripe did not return a registration payment URL.');
        captainRegistrationSessionId = registrationSession.id;
        checkoutUrl = registrationSession.url;
      }
    } catch (error) {
      console.error(`Unable to create Stripe registration payment for team ${teamId}.`, error);
      return res.status(502).json({
        error: registrationPaymentErrorMessage(error, 'Could not start secure registration payment. Please try again.'),
      });
    }
    newTeam.stripeCustomerId = stripeCustomerId;
    newTeam.captainRegistrationSessionId = captainRegistrationSessionId;

    const splitShare = Math.round((totalFee / targetPlayers) * 100) / 100;
    let unallocatedFee = totalFee;
    const createdInvites: TeamInvite[] = normalizedInvites.map((invite) => {
      const feeDue = Math.min(splitShare, unallocatedFee);
      unallocatedFee = Math.max(0, unallocatedFee - feeDue);
      return {
        id: uid('inv'),
        teamId,
        teamName: newTeam.name,
        leagueId,
        leagueName: league.name,
        invitedName: invite.name,
        invitedEmail: invite.email,
        invitedDateOfBirth: invite.dateOfBirth,
        invitedGender: invite.gender,
        position: invite.position,
        isPaidInFullFreeJoin: false,
        status: 'Pending',
        createdAt: nowIso,
        source: 'program-registration',
        feeDue,
      };
    });

    db.teams.push(newTeam);
    db.players.push(newCaptain);
    setTeamConfirmation(newTeam, league);
    db.teamInvites.unshift(...createdInvites);
    if (discount > 0 && promoCode?.trim()) {
      const promo = db.promoCodes.find(
        (entry) => entry.active && entry.code.toLowerCase() === promoCode.trim().toLowerCase()
      );
      if (promo) promo.uses += 1;
    }
    saveDatabase(db);

    if (createdInvites.length > 0) {
      let deliveryResults: boolean[];
      try {
        deliveryResults = await Promise.all(
          createdInvites.map(async (invite) => {
            const inviteUrl = `${appBaseUrl()}/programs?invite=${encodeURIComponent(invite.id)}`;
            await sendAppEmail({
              to: invite.invitedEmail!,
              subject: `Join ${invite.teamName} in ${invite.leagueName}`,
              html: `<p>Hi ${escapeHtml(invite.invitedName)},</p><p>${escapeHtml(newTeam.captainName)} invited you to join ${escapeHtml(newTeam.name)} in ${escapeHtml(league.name)}.</p><p>Your roster fee is $${(invite.feeDue || 0).toFixed(2)}. Sign in with this email to accept:</p><p><a href="${inviteUrl}">Review team invitation</a></p>`,
            });
            invite.emailSentAt = new Date().toISOString();
            return true;
          })
        );
      } catch (error) {
        console.error(`SMTP delivery failed for team ${teamId}.`, error);
        saveDatabase(db);
        return res.status(502).json({
          error: 'Team saved, but invitation email delivery failed. Check SMTP configuration before retrying.',
          db,
          team: newTeam,
          captain: newCaptain,
          checkoutUrl,
          discountApplied: discount,
        });
      }
      saveDatabase(db);
      if (deliveryResults.some((delivered) => !delivered)) {
        return res.status(502).json({
          error: 'Team saved, but one or more invitation emails could not be delivered. Check the email configuration before retrying.',
          db,
          team: newTeam,
          captain: newCaptain,
          checkoutUrl,
          discountApplied: discount,
        });
      }
    }
    res.json({ db, team: newTeam, captain: newCaptain, checkoutUrl, discountApplied: discount });
  });

  app.get('/api/register/team-status/:teamId', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const team = db.teams.find((entry) => entry.id === req.params.teamId);
    if (!team || team.captainAccountId !== identity.userId) {
      return res.status(404).json({ error: 'Registration not found.' });
    }
    const league = db.leagues.find((entry) => entry.id === team.leagueId);
    const captain = db.players.find((entry) => entry.id === team.captainId && entry.teamId === team.id);
    if (!league || !captain) return res.status(404).json({ error: 'Registration not found.' });

    const category = competitionCategory(league);
    const routes = {
      pickup: 'pickup-runs',
      event: 'events',
      tournament: 'tournaments',
      league: 'leagues',
    } as const;
    const alternatives = team.registrationUnavailable
      ? db.leagues
          .filter(
            (entry) =>
              entry.id !== league.id &&
              entry.status === 'OPEN' &&
              competitionCategory(entry) === category &&
              teamCapacityCount(entry.id) < Math.max(0, entry.maxTeams)
          )
          .slice(0, 5)
          .map((entry) => ({
            id: entry.id,
            name: entry.name,
            href: `/${routes[category]}?register=${encodeURIComponent(entry.id)}`,
          }))
      : [];
    return res.json({
      status: team.registrationUnavailable
        ? 'unavailable'
        : captain.registrationStatus === 'Complete'
          ? 'complete'
          : 'pending',
      competitionName: league.name,
      leagueId: league.id,
      category,
      alternatives,
    });
  });

  app.get('/api/register/player-status/:playerId', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const player = db.players.find((entry) => entry.id === req.params.playerId);
    if (!player || player.email.trim().toLowerCase() !== identity.email) {
      return res.status(404).json({ error: 'Registration not found.' });
    }
    const league = db.leagues.find((entry) => entry.id === player.leagueId);
    if (!league) return res.status(404).json({ error: 'Registration not found.' });
    return res.json({
      status: player.registrationStatus === 'Complete' ? 'complete' : 'pending',
      competitionName: league.name,
      leagueId: league.id,
      category: competitionCategory(league),
      alternatives: [],
    });
  });

  app.post('/api/register/split-join', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const {
      splitPayCode,
      playerName,
      playerEmail,
      dateOfBirth,
      position,
      gender,
      waiverSigned,
      waiverSignatureName,
      safetyAcknowledged,
    } = req.body as {
      splitPayCode: string;
      playerName: string;
      playerEmail: string;
      dateOfBirth: string;
      position: Player['position'];
      gender?: 'Male' | 'Female';
      waiverSigned: boolean;
      waiverSignatureName: string;
      safetyAcknowledged: boolean;
    };

    const team = db.teams.find(
      (t) => t.splitPayCode.toLowerCase() === splitPayCode.trim().toLowerCase()
    );
    if (!team) return res.status(404).json({ error: 'Split-pay team code not found' });
    if (team.registrationUnavailable) {
      return res.status(409).json({ error: 'This team registration is no longer available.' });
    }
    const league = db.leagues.find((l) => l.id === team.leagueId);
    if (!league) return res.status(404).json({ error: 'League not found' });
    if (league.status === 'DRAFT') {
      return res.status(409).json({ error: 'This competition is still a draft and is not open for registration.' });
    }
    if (league.registrationAudience === 'free-agents-only') {
      return res.status(409).json({ error: 'This event is open to free-agent registrations only; team-code registration is disabled.' });
    }
    if (!playerName?.trim() || !playerEmail?.trim() || !playerEmail.includes('@')) {
      return res.status(400).json({ error: 'Player full name and valid email are required.' });
    }
    if (playerEmail.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Player email must match your verified account email.' });
    }
    if (!isEligibleAdultBirthDate(dateOfBirth)) {
      return res.status(400).json({ error: 'Participants must be 18 or older. Enter a valid date of birth.' });
    }
    if (!waiverSigned || !waiverSignatureName?.trim()) {
      return res.status(400).json({ error: 'Digital liability waiver signature is required' });
    }
    if (safetyAcknowledged !== true) {
      return res.status(400).json({ error: 'Acknowledge the game safety notice before registering.' });
    }

    const incomingGender: 'Male' | 'Female' = gender === 'Female' ? 'Female' : 'Male';
    const rosterPlayers = db.players.filter((p) => p.teamId === team.id);
    if (db.players.some(
      (player) =>
        player.leagueId === league.id &&
        !player.registrationCancelledAt &&
        !db.teams.find((team) => team.id === player.teamId)?.registrationUnavailable &&
        player.email.trim().toLowerCase() === identity.email
    )) {
      return res.status(409).json({ error: 'You are already registered for this competition. Use your existing player profile.' });
    }
    const pendingTeamInvites = db.teamInvites.filter(
      (invite) =>
        invite.teamId === team.id &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
    );
    if (pendingTeamInvites.some(
      (invite) => invite.invitedEmail?.trim().toLowerCase() === identity.email
    )) {
      return res.status(409).json({ error: 'You already have a pending invitation to this team. Open it from your account dashboard to continue.' });
    }
    const rosterCap = Math.min(team.rosterLimit || league.rosterMaxCap || 11, league.rosterMaxCap || 22);
    const reservedRoster = teamRosterWithReservations(team.id);
    if (reservedRoster.length >= rosterCap) {
      return res.status(409).json({ error: 'This team has no open roster spots.' });
    }
    const evalRes = evaluateTeamRosterAddition(
      team,
      league,
      reservedRoster,
      incomingGender
    );
    if (!evalRes.allowed) {
      return res.status(400).json({ error: evalRes.reason, standbyRecommended: evalRes.standbyRecommended });
    }
    if (evalRes.shouldAutoFlipTo4M7F) {
      team.customMaleCap = 4;
      team.customFemaleCap = 7;
      team.autoFlippedCoEd = true;
    }

    const isPaidInFull = team.amountPaid >= team.totalFee;
    const rawShare = Math.round((team.totalFee / Math.max(1, team.splitTargetPlayers)) * 100) / 100;
    const expectedShare =
      isPaidInFull || team.paymentMode === 'full'
        ? 0
        : Math.min(teamUnallocatedFee(team), rawShare);
    if (!isPaidInFull && team.paymentMode !== 'full' && expectedShare <= 0) {
      return res.status(409).json({
        error: 'All remaining team-fee shares are already assigned to pending players or invitations.',
      });
    }
    if (league.ownerUserId) {
      const capacityError = hostCapacityErrorForAddition(league.ownerUserId, {
        events: 0,
        teams: 0,
        players: 1,
      });
      if (capacityError) return res.status(409).json({ error: capacityError });
    }

    if (expectedShare > 0) {
      const paymentClient = requireStripe(res);
      if (!paymentClient) return;
      const invite: TeamInvite = {
        id: uid('inv'),
        teamId: team.id,
        teamName: team.name,
        leagueId: team.leagueId,
        leagueName: league.name,
        invitedName: playerName.trim(),
        invitedEmail: identity.email,
        invitedGender: incomingGender,
        position: position || 'MID',
        isPaidInFullFreeJoin: false,
        status: 'Payment Pending',
        createdAt: new Date().toISOString(),
        source: 'program-registration',
        feeDue: expectedShare,
      };
      try {
        const routing = await registrationPaymentRouting(league, expectedShare);
        const session = await paymentClient.checkout.sessions.create({
          mode: 'payment',
          payment_intent_data: { ...routing.paymentIntentData, capture_method: 'automatic' },
          customer_email: identity.email,
          allowed_payment_method_types: ['card'],
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
                unit_amount: Math.round(expectedShare * 100),
                product_data: { name: `${team.name} team registration share` },
              },
            },
          ],
          metadata: {
            purpose: 'roster_invite_payment',
            teamInviteId: invite.id,
            teamId: team.id,
            ...routing.metadata,
          },
          success_url: `${appBaseUrl()}/programs?invitePayment=success`,
          cancel_url: `${appBaseUrl()}/programs?invitePayment=cancelled`,
        });
        if (!session.url) throw new Error('Stripe did not return a payment URL.');
        invite.checkoutSessionId = session.id;
        db.teamInvites.unshift(invite);
        saveDatabase(db);
        return res.json({ checkoutUrl: session.url, db, team, invite, amountDue: expectedShare });
      } catch (error) {
        console.error(`Unable to create split-pay checkout for team ${team.id}.`, error);
        return res.status(502).json({
          error: registrationPaymentErrorMessage(error, 'Could not start secure checkout. Please try again.'),
        });
      }
    }

    const isPaymentDone = isPaidInFull || expectedShare === 0;
    const splitShare = isPaymentDone ? expectedShare : 0;
    team.amountPaid = Math.min(team.totalFee, Math.round((team.amountPaid + splitShare) * 100) / 100);

    const nowIso = new Date().toISOString();
    if (team.amountPaid >= team.totalFee) {
      team.registrationStatus = 'Complete';
      team.registrationCompletedAt = team.registrationCompletedAt || nowIso;
    } else {
      team.registrationStatus = 'Pending Payment';
    }

    const newPlayer: Player = {
      id: uid('pl'),
      name: playerName.trim(),
      email: playerEmail.trim(),
      dateOfBirth,
      teamId: team.id,
      leagueId: team.leagueId,
      position: position || 'MID',
      gender: incomingGender,
      jerseyNumber: rosterPlayers.length + 2,
      skillRating: league.skillLevel,
      isCaptain: false,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: nowIso,
      lastMarketActionAt: nowIso,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: true,
      waiverSignedAt: nowIso,
      waiverSignatureName: waiverSignatureName.trim(),
      safetyAcknowledgedAt: nowIso,
      safetyAcknowledgementVersion: REGISTRATION_SAFETY_ACKNOWLEDGEMENT_VERSION,
      registrationPaidAmount: splitShare,
      registrationStatus: isPaymentDone ? 'Complete' : 'Pending Payment',
      registrationCompletedAt: isPaymentDone ? nowIso : undefined,
    };
    db.players.push(newPlayer);
    markTeamRosterChanged(team, nowIso);
    setTeamConfirmation(team, league);
    saveDatabase(db);
    res.json({
      db,
      team,
      player: newPlayer,
      paidShare: splitShare,
      autoFlippedCoEd: evalRes.shouldAutoFlipTo4M7F,
    });
  });

  app.post('/api/register/solo', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const {
      leagueId,
      playerName,
      playerEmail,
      dateOfBirth,
      position,
      gender,
      availableToSub,
      waiverSigned,
      waiverSignatureName,
      safetyAcknowledged,
      paymentProcessed,
      inviteFriend,
      friendName,
      friendEmail,
      friendGender,
      friendPosition,
      onCallPartner,
    } = req.body as {
      leagueId: string;
      playerName: string;
      playerEmail: string;
      dateOfBirth: string;
      position: Player['position'];
      gender?: 'Male' | 'Female';
      availableToSub?: boolean;
      waiverSigned: boolean;
      waiverSignatureName: string;
      safetyAcknowledged: boolean;
      paymentProcessed?: boolean;
      inviteFriend?: boolean;
      friendName?: string;
      friendEmail?: string;
      friendGender?: 'Male' | 'Female';
      friendPosition?: Player['position'];
      onCallPartner?: {
        partnerName: string;
        partnerEmail: string;
        partnerPhone?: string;
        rotationMode: 'alternate-games' | 'alternate-weeks' | 'flexible';
        scheduleNotes?: string;
      };
    };

    const league = db.leagues.find((l) => l.id === leagueId);
    if (!league) return res.status(404).json({ error: 'League not found' });
    if (league.status === 'DRAFT') {
      return res.status(409).json({ error: 'This competition is still a draft and is not open for registration.' });
    }
    if (onCallPartner && league.allowOnCallRegistration === false) {
      return res.status(409).json({ error: 'On-call partner registrations are disabled for this competition.' });
    }
    if (!playerName?.trim() || !playerEmail?.trim() || !playerEmail.includes('@')) {
      return res.status(400).json({ error: 'Player full name and valid email are required.' });
    }
    if (playerEmail.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Player email must match your verified account email.' });
    }
    if (!isEligibleAdultBirthDate(dateOfBirth)) {
      return res.status(400).json({ error: 'Participants must be 18 or older. Enter a valid date of birth.' });
    }
    const incomingGender: 'Male' | 'Female' = gender === 'Female' ? 'Female' : 'Male';
    const divCheck = checkDivisionGenderEligibility(league.division, incomingGender);
    if (!divCheck.allowed) {
      return res.status(400).json({ error: divCheck.reason });
    }
    if (!waiverSigned || !waiverSignatureName?.trim()) {
      return res.status(400).json({ error: 'Digital liability waiver signature is required' });
    }
    if (safetyAcknowledged !== true) {
      return res.status(400).json({ error: 'Acknowledge the game safety notice before registering.' });
    }
    if (inviteFriend && !friendName?.trim()) {
      return res.status(400).json({ error: 'Friend full name is required when inviting a friend.' });
    }
    if (inviteFriend && onCallPartner) {
      return res.status(400).json({
        error: 'Choose either an on-call partner or a friend invite for this free-agent registration.',
      });
    }
    if (
      onCallPartner &&
      (
        !onCallPartner.partnerName?.trim() ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(onCallPartner.partnerEmail || '') ||
        onCallPartner.partnerEmail.trim().toLowerCase() === playerEmail.trim().toLowerCase()
      )
    ) {
      return res.status(400).json({
        error: 'Enter a valid on-call partner name and a different partner email address.',
      });
    }

    const fullFee = Math.max(0, league.entryFeeSolo);
    const fee = onCallPartner ? fullFee / 2 : fullFee;
    const isPaymentDone = fee === 0;
    const primaryEmail = identity.email.trim().toLowerCase();
    const pendingPrimaryTeamInvite = db.teamInvites.some(
      (invite) =>
        invite.leagueId === league.id &&
        invite.invitedEmail?.trim().toLowerCase() === primaryEmail &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
    );
    if (pendingPrimaryTeamInvite) {
      return res.status(409).json({
        error: 'You already have a pending team invitation in this competition. Accept it or ask the host to cancel it before registering again.',
      });
    }
    if (
      db.players.some(
        (entry) =>
          entry.leagueId === league.id &&
          !entry.registrationCancelledAt &&
          !db.teams.find((team) => team.id === entry.teamId)?.registrationUnavailable &&
          entry.onCallPartner?.partnerEmail.trim().toLowerCase() === primaryEmail
      )
    ) {
      return res.status(409).json({
        error: 'Your account is already listed as an on-call partner in this competition.',
      });
    }
    if (onCallPartner) {
      const partnerEmail = onCallPartner.partnerEmail.trim().toLowerCase();
      const partnerAlreadyRegistered = db.players.some(
        (entry) =>
          entry.leagueId === league.id &&
          !entry.registrationCancelledAt &&
          !db.teams.find((team) => team.id === entry.teamId)?.registrationUnavailable &&
          (entry.email.trim().toLowerCase() === partnerEmail ||
            entry.onCallPartner?.partnerEmail.trim().toLowerCase() === partnerEmail)
      );
      const partnerHasPendingTeamInvite = db.teamInvites.some(
        (invite) =>
          invite.leagueId === league.id &&
          invite.invitedEmail?.trim().toLowerCase() === partnerEmail &&
          (invite.status === 'Pending' || invite.status === 'Payment Pending')
      );
      const partnerHasPendingFriendInvite = db.freeAgentInvites.some(
        (invite) =>
          invite.leagueId === league.id &&
          invite.friendEmail?.trim().toLowerCase() === partnerEmail &&
          invite.status === 'Pending'
      );
      if (
        partnerAlreadyRegistered ||
        partnerHasPendingTeamInvite ||
        partnerHasPendingFriendInvite
      ) {
        return res.status(409).json({
          error: 'Your on-call partner already has a registration or pending invitation in this competition.',
        });
      }
    }
    const existingPlayer = db.players.find(
      (entry) =>
        entry.leagueId === league.id &&
        !entry.registrationCancelledAt &&
        !db.teams.find((team) => team.id === entry.teamId)?.registrationUnavailable &&
        entry.email.trim().toLowerCase() === identity.email
    );
    if (existingPlayer) {
      if (existingPlayer.registrationStatus === 'Complete') {
        return res.status(409).json({ error: 'You are already registered for this competition.' });
      }
      if (!paymentProcessed || !existingPlayer.isFreeAgent) {
        return res.status(409).json({ error: 'A registration for this competition is already in progress. Continue from your account dashboard.' });
      }
      const existingTeam = db.teams.find((entry) => entry.id === existingPlayer.teamId);
      if (!existingTeam) return res.status(404).json({ error: 'Registration team not found.' });
      const paymentClient = requireStripe(res);
      if (!paymentClient) return;
      try {
        const checkoutUrl = await createFreeAgentCheckout(
          paymentClient,
          existingPlayer,
          existingTeam,
          league,
          identity.userId,
          existingPlayer.onCallPartner ? fullFee / 2 : undefined
        );
        saveDatabase(db);
        return res.json({
          db,
          team: existingTeam,
          player: existingPlayer,
          checkoutUrl,
          amountDue: Math.max(0, fee - (existingPlayer.registrationPaidAmount || 0)),
        });
      } catch (error) {
        console.error(`Unable to create free-agent checkout for player ${existingPlayer.id}.`, error);
        return res.status(502).json({
          error: registrationPaymentErrorMessage(error, 'Could not start secure registration payment. Please try again.'),
        });
      }
    }

    const rosterLimit = Math.max(1, Math.floor(Number(league.rosterMaxCap) || 11));
    const physicalFreeAgentCount = db.players
      .filter(
        (entry) =>
          entry.leagueId === league.id &&
          entry.isFreeAgent === true &&
          !entry.registrationCancelledAt &&
          !db.teams.find((team) => team.id === entry.teamId)?.registrationUnavailable
      )
      .reduce((count, entry) => count + (entry.onCallPartner ? 2 : 1), 0);
    const requestedPhysicalCount = onCallPartner ? 2 : 1;
    if (physicalFreeAgentCount + requestedPhysicalCount > rosterLimit) {
      return res.status(409).json({
        error: onCallPartner
          ? `This league’s ${rosterLimit}-player free-agent limit is full. An on-call pair requires 2 spots.`
          : 'This league’s free-agent roster limit is full.',
      });
    }

    if (
      isPickupTournamentFormat(league.tournamentEventFormat) &&
      pickupCapacityReached(
        league,
        position || 'MID',
        requestedPhysicalCount
      )
    ) {
      return res.status(409).json({
        error: 'This pickup session has reached the player or position limit.',
        canJoinWaitlist: true,
      });
    }

    let houseTeam = db.teams.find((t) => {
      if (t.leagueId !== leagueId || t.stripeCustomerId || t.registrationUnavailable) return false;
      const squad = db.players.filter((p) => p.teamId === t.id);
      const physicalSquadSize = squad.reduce(
        (count, entry) => count + (entry.onCallPartner ? 2 : 1),
        0
      );
      const requestedPhysicalSize = onCallPartner ? 2 : 1;
      const ev = evaluateTeamRosterAddition(
        t,
        league,
        teamRosterWithReservations(t.id),
        incomingGender
      );
      return (
        ev.allowed &&
        physicalSquadSize + requestedPhysicalSize <= (league.rosterMaxCap || 11) &&
        (t.name.toLowerCase().includes('house') || physicalSquadSize < (league.rosterMaxCap || 11))
      );
    });

    const isNewHouseTeam = !houseTeam;
    if (league.ownerUserId) {
      const capacityError = hostCapacityErrorForAddition(league.ownerUserId, {
        events: 0,
        teams: isNewHouseTeam ? 1 : 0,
        players: requestedPhysicalCount + (inviteFriend ? 1 : 0),
      });
      if (capacityError) return res.status(409).json({ error: capacityError });
    }
    const nowIso = new Date().toISOString();
    if (!houseTeam) {
      const tid = uid('tm');
      houseTeam = {
        id: tid,
        leagueId,
        name: 'House Free Agents FC',
        tag: 'HFA',
        captainId: '',
        captainName: playerName.trim(),
        kitColor: '#10B981',
        kitColorName: 'Emerald',
        awayKitColor: '#FFFFFF',
        awayKitColorName: 'Away White',
        badgeStyle: 'Circle',
        bio: 'Solo Free Agent House Squad',
        rosterLimit: league.rosterMaxCap || 11,
        rosterRevision: 0,
        rosterChemistrySince: nowIso,
        seasonObjectiveTitle: 'Build Momentum',
        seasonObjectiveDescription: 'Earn at least one point with a draw or win.',
        standbyWaitlist: [],
        splitPayCode: 'HOUSE' + Math.floor(10 + Math.random() * 89),
        splitTargetPlayers: 10,
        totalFee: league.entryFeeTeam,
        amountPaid: 0,
        paymentMode: 'split',
        registrationPaymentsRequireStripe:
          league.entryFeeTeam > 0 || league.entryFeeSolo > 0,
        registrationStatus: league.entryFeeTeam === 0 ? 'Complete' : 'Pending Payment',
        registrationCompletedAt: league.entryFeeTeam === 0 ? nowIso : undefined,
      };
    } else {
      const ev = evaluateTeamRosterAddition(
        houseTeam,
        league,
        teamRosterWithReservations(houseTeam.id),
        incomingGender
      );
      if (ev.shouldAutoFlipTo4M7F) {
        houseTeam.customMaleCap = 4;
        houseTeam.customFemaleCap = 7;
        houseTeam.autoFlippedCoEd = true;
      }
      if (houseTeam.amountPaid >= houseTeam.totalFee) {
        houseTeam.registrationStatus = 'Complete';
        houseTeam.registrationCompletedAt = houseTeam.registrationCompletedAt || nowIso;
      }
    }

    const pid = uid('pl');
    if (!houseTeam.captainId) houseTeam.captainId = pid;

    const newPlayer: Player = {
      id: pid,
      name: playerName.trim(),
      email: playerEmail.trim(),
      dateOfBirth,
      teamId: houseTeam.id,
      leagueId,
      position: position || 'MID',
      gender: incomingGender,
      jerseyNumber: db.players.filter((p) => p.teamId === houseTeam!.id).length + 3,
      skillRating: league.skillLevel,
      isCaptain: houseTeam.captainId === pid,
      isFreeAgent: true,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      availableToSub: availableToSub ?? true,
      joinedTeamAt: nowIso,
      lastMarketActionAt: nowIso,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: true,
      waiverSignedAt: nowIso,
      waiverSignatureName: waiverSignatureName.trim(),
      safetyAcknowledgedAt: nowIso,
      safetyAcknowledgementVersion: REGISTRATION_SAFETY_ACKNOWLEDGEMENT_VERSION,
      registrationPaidAmount: 0,
      registrationStatus: isPaymentDone ? 'Complete' : 'Pending Payment',
      registrationCompletedAt: isPaymentDone ? nowIso : undefined,
      onCallPartner: onCallPartner
        ? {
            partnerName: onCallPartner.partnerName.trim(),
            partnerEmail: onCallPartner.partnerEmail.trim().toLowerCase(),
            partnerPhone: onCallPartner.partnerPhone?.trim() || undefined,
            rotationMode: onCallPartner.rotationMode,
            scheduleNotes: onCallPartner.scheduleNotes?.trim() || undefined,
            primarySharePaid: 0,
            partnerSharePaid: 0,
            primaryPaymentStatus: 'Pending',
            partnerPaymentStatus: 'Pending',
            partnerInviteToken: randomBytes(24).toString('hex'),
            primaryAvailableForHandoff: true,
            partnerAvailableForHandoff: false,
            primaryUnavailableMatchIds: [],
            partnerUnavailableMatchIds: [],
            makeupMatchIds: [],
            primaryMakeupMatchIds: [],
            partnerMakeupMatchIds: [],
            handoffs: [],
          }
        : undefined,
    };
    let checkoutUrl: string | undefined;
    let partnerCheckoutUrl: string | undefined;
    let partnerInviteDeliveryError: string | undefined;
    if (paymentProcessed && fee > 0) {
      const paymentClient = requireStripe(res);
      if (!paymentClient) return;
      try {
        checkoutUrl = await createFreeAgentCheckout(
          paymentClient,
          newPlayer,
          houseTeam,
          league,
          identity.userId,
          onCallPartner ? fullFee / 2 : undefined
        );
      } catch (error) {
        console.error(`Unable to create free-agent checkout for player ${newPlayer.id}.`, error);
        return res.status(502).json({
          error: registrationPaymentErrorMessage(error, 'Could not start secure registration payment. Please try again.'),
        });
      }
    }
    if (paymentProcessed && onCallPartner && fullFee > 0) {
      const paymentClient = requireStripe(res);
      if (!paymentClient) return;
      try {
        partnerCheckoutUrl = await createOnCallPartnerCheckout(
          paymentClient,
          newPlayer,
          houseTeam,
          league
        );
        try {
          await sendAppEmail({
            to: onCallPartner.partnerEmail.trim().toLowerCase(),
            subject: 'Your Ball Out Soccer on-call partner payment link',
            html: `<p>Hi ${escapeHtml(onCallPartner.partnerName.trim())},</p><p>${escapeHtml(playerName.trim())} added you as their on-call partner for <strong>${escapeHtml(league.name)}</strong>.</p><p><a href="${partnerCheckoutUrl}">Pay your on-call partner share</a></p><p>The shared schedule rotation is ${escapeHtml(onCallPartner.rotationMode.replace('-', ' '))}.</p>`,
          });
        } catch (emailError) {
          partnerInviteDeliveryError =
            emailError instanceof Error
              ? emailError.message
              : 'The partner payment email could not be delivered.';
          console.error('Unable to email on-call partner payment link.', emailError);
        }
      } catch (error) {
        console.error('Unable to create on-call partner checkout.', error);
        return res.status(502).json({
          error: registrationPaymentErrorMessage(
            error,
            'Could not create the partner’s secure payment link. Please try again.'
          ),
        });
      }
    }
    houseTeam.registrationPaymentsRequireStripe =
      houseTeam.registrationPaymentsRequireStripe === true ||
      league.entryFeeTeam > 0 ||
      fee > 0;
    if (isNewHouseTeam) db.teams.push(houseTeam);
    db.players.push(newPlayer);
    if (newPlayer.onCallPartner) {
      const rotationMatches = db.matches
        .filter(
          (match) =>
            match.leagueId === league.id &&
            (match.homeTeamId === houseTeam!.id || match.awayTeamId === houseTeam!.id)
        )
        .sort((a, b) =>
          `${a.scheduledDate}${a.scheduledTime}`.localeCompare(
            `${b.scheduledDate}${b.scheduledTime}`
          )
        );
      const assignments: Record<string, 'primary' | 'partner' | 'both'> = {};
      rotationMatches.forEach((match, index) => {
        if (newPlayer.onCallPartner!.rotationMode === 'flexible') return;
        const rotationIndex =
          newPlayer.onCallPartner!.rotationMode === 'alternate-weeks'
            ? match.week
            : index + 1;
        assignments[match.id] = rotationIndex % 2 === 1 ? 'primary' : 'partner';
      });
      newPlayer.onCallPartner.matchAssignments = assignments;
    }
    setTeamConfirmation(houseTeam, league);
    if (!isNewHouseTeam) markTeamRosterChanged(houseTeam, nowIso);
    db.doneDeals.unshift({
      id: uid('dd'),
      leagueId,
      kind: 'free_agent',
      summary: `${playerName.trim()} placed onto ${houseTeam.name}`,
      details: isPaymentDone
        ? `Free Agent (${position} · ${incomingGender}) · No payment required — Complete`
        : `Free Agent (${position} · ${incomingGender}) · Pending Payment ($${fee} due)`,
      timestamp: nowIso,
    });

    let createdFriendInvite: FreeAgentFriendInvite | undefined;
    if (inviteFriend && friendName?.trim()) {
      createdFriendInvite = {
        id: uid('fainv'),
        leagueId,
        leagueName: league.name,
        inviterPlayerId: newPlayer.id,
        inviterName: newPlayer.name,
        inviterTeamId: houseTeam.id,
        friendName: friendName.trim(),
        friendEmail: friendEmail?.trim() || undefined,
        friendGender: friendGender === 'Female' ? 'Female' : 'Male',
        friendPosition: friendPosition || 'MID',
        selfFee: league.entryFeeSolo,
        friendFee: league.entryFeeSolo,
        totalIfAccepted: league.entryFeeSolo * 2,
        status: 'Pending',
        createdAt: nowIso,
      };
      db.freeAgentInvites.unshift(createdFriendInvite);
    }

    saveDatabase(db);
    res.json({
      db,
      team: houseTeam,
      player: newPlayer,
      friendInvite: createdFriendInvite,
      checkoutUrl,
      partnerCheckoutUrl,
      partnerInviteDeliveryError,
      amountDue: fee,
    });
  });

  app.post('/api/on-call/swap-request', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const { playerId, requestedMatchId, offeredMatchId, requestId, action } = req.body as {
      playerId?: string;
      requestedMatchId?: string;
      offeredMatchId?: string;
      requestId?: string;
      action?: 'accept' | 'reject';
    };
    const player = db.players.find((entry) => entry.id === playerId);
    if (!player?.onCallPartner) {
      return res.status(404).json({ error: 'On-call partnership not found.' });
    }
    const onCall = player.onCallPartner;
    const accountEmail = identity.email.trim().toLowerCase();
    const role =
      player.email.trim().toLowerCase() === accountEmail
        ? 'primary'
        : onCall.partnerEmail.trim().toLowerCase() === accountEmail
          ? 'partner'
          : undefined;
    if (!role) {
      return res.status(403).json({ error: 'Only this on-call partnership can manage schedule swaps.' });
    }

    const swapRequests = onCall.swapRequests || [];
    if (requestId) {
      const request = swapRequests.find((entry) => entry.id === requestId);
      if (!request || request.status !== 'Pending') {
        return res.status(404).json({ error: 'Pending swap request not found.' });
      }
      if (request.requestedBy === role) {
        return res.status(403).json({ error: 'The partner who received this request must respond.' });
      }
      if (action !== 'accept' && action !== 'reject') {
        return res.status(400).json({ error: 'Choose whether to accept or decline the swap.' });
      }
      if (action === 'accept') {
        const assignments = onCall.matchAssignments || {};
        const requestedAssignment = assignments[request.requestedMatchId];
        const offeredAssignment = assignments[request.offeredMatchId];
        if (
          requestedAssignment !== request.requestedBy ||
          offeredAssignment !== (request.requestedBy === 'primary' ? 'partner' : 'primary')
        ) {
          return res.status(409).json({ error: 'The schedule changed. Refresh and request a new swap.' });
        }
        assignments[request.requestedMatchId] = offeredAssignment;
        assignments[request.offeredMatchId] = requestedAssignment;
        onCall.matchAssignments = assignments;
      }
      request.status = action === 'accept' ? 'Accepted' : 'Rejected';
      request.respondedAt = new Date().toISOString();
      onCall.rotationHistory = [
        ...(onCall.rotationHistory || []),
        {
          id: uid('orh'),
          type: action === 'accept' ? 'Swap Approved' : 'Swap Declined',
          message: action === 'accept'
            ? 'The rotation game swap was approved.'
            : 'The rotation game swap was declined.',
          actorRole: role,
          affectedRole: request.requestedBy,
          matchId: request.requestedMatchId,
          createdAt: request.respondedAt,
        },
      ];
      onCall.swapRequests = swapRequests;
      saveDatabase(db);
      return res.json({ db, request });
    }

    if (!requestedMatchId || !offeredMatchId) {
      return res.status(400).json({ error: 'Choose both games to trade.' });
    }
    const requestedMatch = db.matches.find((entry) => entry.id === requestedMatchId);
    const offeredMatch = db.matches.find((entry) => entry.id === offeredMatchId);
    if (
      !requestedMatch ||
      !offeredMatch ||
      requestedMatch.leagueId !== player.leagueId ||
      offeredMatch.leagueId !== player.leagueId ||
      requestedMatch.status !== 'Scheduled' ||
      offeredMatch.status !== 'Scheduled'
    ) {
      return res.status(400).json({ error: 'Both games must be scheduled in this league.' });
    }
    const assignments = onCall.matchAssignments || {};
    const otherRole = role === 'primary' ? 'partner' : 'primary';
    if (
      assignments[requestedMatchId] !== role ||
      assignments[offeredMatchId] !== otherRole
    ) {
      return res.status(400).json({
        error: 'You can only trade one of your games for one of your partner’s games.',
      });
    }
    if (
      swapRequests.some(
        (entry) =>
          entry.status === 'Pending' &&
          entry.requestedMatchId === requestedMatchId &&
          entry.offeredMatchId === offeredMatchId
      )
    ) {
      return res.status(409).json({ error: 'A pending swap request already exists for these games.' });
    }
    const request: OnCallSwapRequest = {
      id: uid('osw'),
      requestedBy: role,
      requestedMatchId,
      offeredMatchId,
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };
    swapRequests.push(request);
    onCall.swapRequests = swapRequests;
    onCall.rotationHistory = [
      ...(onCall.rotationHistory || []),
      {
        id: uid('orh'),
        type: 'Swap Requested',
        message: 'A game-slot swap was requested from the partner.',
        actorRole: role,
        affectedRole: otherRole,
        matchId: requestedMatchId,
        createdAt: request.createdAt,
      },
    ];
    saveDatabase(db);
    let notificationDeliveryError: string | undefined;
    const recipientEmail =
      role === 'primary' ? onCall.partnerEmail.trim().toLowerCase() : player.email.trim().toLowerCase();
    const recipientName =
      role === 'primary' ? onCall.partnerName.trim() : player.name.trim();
    const requesterName =
      role === 'primary' ? player.name.trim() : onCall.partnerName.trim();
    const requestedGame = requestedMatch
      ? `${requestedMatch.scheduledDate} at ${requestedMatch.scheduledTime} (${requestedMatch.homeTeamName} vs ${requestedMatch.awayTeamName})`
      : 'your assigned game';
    const offeredGame = offeredMatch
      ? `${offeredMatch.scheduledDate} at ${offeredMatch.scheduledTime} (${offeredMatch.homeTeamName} vs ${offeredMatch.awayTeamName})`
      : 'your partner’s assigned game';
    try {
      await sendAppEmail({
        to: recipientEmail,
        subject: `Schedule swap request for ${db.leagues.find((entry) => entry.id === player.leagueId)?.name || 'your league'}`,
        html: `<p>Hi ${escapeHtml(recipientName)},</p><p>${escapeHtml(requesterName)} requested an on-call schedule swap.</p><p>Requested game: <strong>${escapeHtml(requestedGame)}</strong><br>Offered game: <strong>${escapeHtml(offeredGame)}</strong></p><p><a href="${appBaseUrl()}/schedule">Review the request and choose Accept or Decline</a></p>`,
      });
    } catch (error) {
      console.error(`Unable to notify on-call partner ${recipientEmail} about swap ${request.id}.`, error);
      notificationDeliveryError =
        'The swap request was saved, but the partner email notification could not be delivered.';
    }
    return res.status(201).json({ db, request, notificationDeliveryError });
  });

  app.post('/api/on-call/handoff', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const { playerId, matchId, unavailable, availableForHandoff } = req.body as {
      playerId?: string;
      matchId?: string;
      unavailable?: boolean;
      availableForHandoff?: boolean;
    };
    const player = db.players.find((entry) => entry.id === playerId);
    if (!player?.onCallPartner) {
      return res.status(404).json({ error: 'On-call partnership not found.' });
    }
    const onCall = player.onCallPartner;
    const accountEmail = identity.email.trim().toLowerCase();
    const role =
      player.email.trim().toLowerCase() === accountEmail
        ? 'primary'
        : onCall.partnerEmail.trim().toLowerCase() === accountEmail
          ? 'partner'
          : undefined;
    if (!role) {
      return res.status(403).json({ error: 'Only this on-call partnership can update availability.' });
    }

    const assignments = onCall.matchAssignments || {};
    const originalAssignments = onCall.bothCoverageOriginalAssignments || {};
    const teammateOutOfMatch = (match: Match): boolean =>
      db.rsvps.some(
        (rsvp) =>
          rsvp.matchId === match.id &&
          rsvp.teamId === player.teamId &&
          rsvp.playerId !== player.id &&
          rsvp.status === 'OUT'
      );
    const applyBothCoverage = (
      match: Match
    ): 'bothAvailable' | 'neitherAvailable' | null => {
      const currentAssignment = assignments[match.id];
      if (
        currentAssignment !== 'primary' &&
        currentAssignment !== 'partner' &&
        currentAssignment !== 'both'
      ) {
        return null;
      }
      const bothAvailable =
        onCall.primaryAvailableForHandoff === true &&
        onCall.partnerAvailableForHandoff === true;
      const neitherAvailable =
        onCall.primaryAvailableForHandoff !== true &&
        onCall.partnerAvailableForHandoff !== true;
      const shouldBothPlay =
        neitherAvailable || (bothAvailable && teammateOutOfMatch(match));
      if (shouldBothPlay && currentAssignment !== 'both') {
        originalAssignments[match.id] = currentAssignment;
        assignments[match.id] = 'both';
        onCall.bothCoverageOriginalAssignments = originalAssignments;
        onCall.matchAssignments = assignments;
        return bothAvailable ? 'bothAvailable' : 'neitherAvailable';
      }
      if (!shouldBothPlay && currentAssignment === 'both') {
        const originalAssignment = originalAssignments[match.id];
        if (originalAssignment) {
          assignments[match.id] = originalAssignment;
          delete originalAssignments[match.id];
          onCall.bothCoverageOriginalAssignments = originalAssignments;
          onCall.matchAssignments = assignments;
        }
      }
      return null;
    };
    const grantMakeupWeeks = (
      unavailableRole: 'primary' | 'partner',
      coveringRole: 'primary' | 'partner'
    ): string[] => {
      const missedCount = (onCall.handoffs || []).filter(
        (handoff) =>
          handoff.unavailableRole === unavailableRole &&
          handoff.coveringRole === coveringRole
      ).length;
      const targetMakeupCount = Math.floor(missedCount / 2) * 2;
      const makeupMatchIds =
        unavailableRole === 'primary'
          ? onCall.primaryMakeupMatchIds || []
          : onCall.partnerMakeupMatchIds || [];
      const needed = Math.max(0, targetMakeupCount - makeupMatchIds.length);
      if (needed === 0) return [];
      const futureMatches = db.matches
        .filter(
          (entry) =>
            entry.leagueId === player.leagueId &&
            entry.status === 'Scheduled' &&
            assignments[entry.id] === coveringRole &&
            !makeupMatchIds.includes(entry.id)
        )
        .sort((a, b) =>
          `${a.scheduledDate}${a.scheduledTime}`.localeCompare(
            `${b.scheduledDate}${b.scheduledTime}`
          )
        );
      const granted = futureMatches.slice(0, needed).map((entry) => entry.id);
      granted.forEach((matchId) => {
        assignments[matchId] = unavailableRole;
      });
      onCall.rotationHistory = [
        ...(onCall.rotationHistory || []),
        ...granted.map((matchId): OnCallRotationHistoryEntry => ({
          id: uid('orh'),
          type: 'Makeup Earned',
          message: 'A two-week balance adjustment earned a makeup game slot.',
          affectedRole: unavailableRole,
          matchId,
          createdAt: new Date().toISOString(),
        })),
      ];
      if (unavailableRole === 'primary') {
        onCall.primaryMakeupMatchIds = [...makeupMatchIds, ...granted];
      } else {
        onCall.partnerMakeupMatchIds = [...makeupMatchIds, ...granted];
      }
      onCall.makeupMatchIds = [
        ...new Set([...(onCall.makeupMatchIds || []), ...granted]),
      ];
      onCall.matchAssignments = assignments;
      return granted;
    };

    if (typeof availableForHandoff === 'boolean') {
      if (role === 'primary') {
        onCall.primaryAvailableForHandoff = availableForHandoff;
      } else {
        onCall.partnerAvailableForHandoff = availableForHandoff;
      }
      let processedCount = 0;
      if (availableForHandoff) {
        const unavailableRole = role === 'primary' ? 'partner' : 'primary';
        const pendingUnavailableMatchIds =
          unavailableRole === 'primary'
            ? onCall.primaryUnavailableMatchIds || []
            : onCall.partnerUnavailableMatchIds || [];
        const pendingMatches = pendingUnavailableMatchIds
          .filter((matchId) => assignments[matchId] === unavailableRole)
          .map((matchId) => db.matches.find((entry) => entry.id === matchId))
          .filter((entry): entry is Match => Boolean(entry));
        for (const missedMatch of pendingMatches) {
          const assignedMatches = db.matches
            .filter(
              (entry) =>
                entry.leagueId === player.leagueId &&
                entry.status === 'Scheduled' &&
                assignments[entry.id] === unavailableRole
            )
            .sort((a, b) =>
              `${a.scheduledDate}${a.scheduledTime}`.localeCompare(
                `${b.scheduledDate}${b.scheduledTime}`
              )
            );
          const missedIndex = assignedMatches.findIndex(
            (entry) => entry.id === missedMatch.id
          );
          const nextAssignedMatch =
            missedIndex >= 0 ? assignedMatches[missedIndex + 1] : undefined;
          assignments[missedMatch.id] = role;
          if (nextAssignedMatch) assignments[nextAssignedMatch.id] = role;
          onCall.handoffs = [
            ...(onCall.handoffs || []),
            {
              id: uid('ohd'),
              unavailableRole,
              coveringRole: role,
              missedMatchId: missedMatch.id,
              nextAssignedMatchId: nextAssignedMatch?.id,
              createdAt: new Date().toISOString(),
            },
          ];
          onCall.rotationHistory = [
            ...(onCall.rotationHistory || []),
            {
              id: uid('orh'),
              type: 'Handoff',
              message: 'Automatic coverage handoff was completed.',
              actorRole: role,
              affectedRole: unavailableRole,
              matchId: missedMatch.id,
              createdAt: new Date().toISOString(),
            },
          ];
          grantMakeupWeeks(unavailableRole, role);
          processedCount += 1;
        }
        onCall.matchAssignments = assignments;
      }
      db.matches
        .filter(
          (entry) =>
            entry.leagueId === player.leagueId &&
            entry.status === 'Scheduled'
        )
        .forEach(applyBothCoverage);
      saveDatabase(db);
      return res.json({
        db,
        availableForHandoff,
        processedCount,
        message:
          processedCount > 0
            ? `${processedCount} automatic handoff${processedCount === 1 ? '' : 's'} completed.`
            : undefined,
      });
    }

    if (!matchId || typeof unavailable !== 'boolean') {
      return res.status(400).json({ error: 'Choose a match and availability state.' });
    }
    const match = db.matches.find((entry) => entry.id === matchId);
    if (
      !match ||
      match.leagueId !== player.leagueId ||
      match.status !== 'Scheduled'
    ) {
      return res.status(400).json({ error: 'This match is not scheduled in your league.' });
    }
    if (assignments[matchId] !== role) {
      return res.status(400).json({ error: 'This game is not assigned to you.' });
    }

    const unavailableMatchIds =
      role === 'primary'
        ? onCall.primaryUnavailableMatchIds || []
        : onCall.partnerUnavailableMatchIds || [];
    if (unavailable) {
      if (role === 'primary') {
        onCall.primaryAvailableForHandoff = false;
      } else {
        onCall.partnerAvailableForHandoff = false;
      }
      if (!unavailableMatchIds.includes(matchId)) unavailableMatchIds.push(matchId);
      if (role === 'primary') {
        onCall.primaryUnavailableMatchIds = unavailableMatchIds;
      } else {
        onCall.partnerUnavailableMatchIds = unavailableMatchIds;
      }

      const otherRole = role === 'primary' ? 'partner' : 'primary';
      const otherAvailable =
        otherRole === 'primary'
          ? onCall.primaryAvailableForHandoff === true
          : onCall.partnerAvailableForHandoff === true;
      const coverageReason = applyBothCoverage(match);
      if (coverageReason) {
        saveDatabase(db);
        return res.json({
          db,
          handoff: false,
          bothPartnersAssigned: true,
          message:
            coverageReason === 'bothAvailable'
              ? 'Both partners can play because both are available and another teammate is out.'
              : 'Both partners can play because neither partner is available.',
        });
      }
      if (!otherAvailable) {
        saveDatabase(db);
        return res.json({
          db,
          handoff: false,
          message: 'Unavailable saved. Your partner has not marked themselves available to cover.',
        });
      }

      const assignedMatches = db.matches
        .filter(
          (entry) =>
            entry.leagueId === player.leagueId &&
            entry.status === 'Scheduled' &&
            assignments[entry.id] === role
        )
        .sort((a, b) =>
          `${a.scheduledDate}${a.scheduledTime}`.localeCompare(
            `${b.scheduledDate}${b.scheduledTime}`
          )
        );
      const missedIndex = assignedMatches.findIndex((entry) => entry.id === matchId);
      const nextAssignedMatch =
        missedIndex >= 0 ? assignedMatches[missedIndex + 1] : undefined;
      assignments[matchId] = otherRole;
      if (nextAssignedMatch) assignments[nextAssignedMatch.id] = otherRole;
      onCall.matchAssignments = assignments;
      onCall.handoffs = [
        ...(onCall.handoffs || []),
        {
          id: uid('ohd'),
          unavailableRole: role,
          coveringRole: otherRole,
          missedMatchId: matchId,
          nextAssignedMatchId: nextAssignedMatch?.id,
          createdAt: new Date().toISOString(),
        },
      ];
      onCall.rotationHistory = [
        ...(onCall.rotationHistory || []),
        {
          id: uid('orh'),
          type: 'Handoff',
          message: 'Automatic coverage handoff was completed.',
          actorRole: otherRole,
          affectedRole: role,
          matchId,
          createdAt: new Date().toISOString(),
        },
      ];
      grantMakeupWeeks(role, otherRole);
      saveDatabase(db);
      return res.json({
        db,
        handoff: true,
        nextAssignedMatchId: nextAssignedMatch?.id,
        message: nextAssignedMatch
          ? 'Automatic handoff complete. Your partner will cover this game and your next assigned game.'
          : 'Automatic handoff complete. Your partner will cover this game.',
      });
    }

    const remainingUnavailable = unavailableMatchIds.filter((entry) => entry !== matchId);
    if (role === 'primary') {
      onCall.primaryUnavailableMatchIds = remainingUnavailable;
    } else {
      onCall.partnerUnavailableMatchIds = remainingUnavailable;
    }
    saveDatabase(db);
    return res.json({ db, handoff: false, message: 'Availability updated.' });
  });

  app.post('/api/on-call/deactivate', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const playerId = String(req.body?.playerId || '');
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    const player = db.players.find((entry) => entry.id === playerId);
    if (!player?.onCallPartner) return res.status(404).json({ error: 'On-call partnership not found.' });
    const onCall = player.onCallPartner;
    const accountEmail = identity.email.trim().toLowerCase();
    const role =
      player.email.trim().toLowerCase() === accountEmail
        ? 'primary'
        : onCall.partnerEmail.trim().toLowerCase() === accountEmail
          ? 'partner'
          : undefined;
    const team = db.teams.find((entry) => entry.id === player.teamId);
    const league = db.leagues.find((entry) => entry.id === player.leagueId);
    const isCaptainOrHost =
      team?.captainAccountId === identity.userId ||
      league?.ownerUserId === identity.userId ||
      identity.role === 'admin';
    if (!role && !isCaptainOrHost) {
      return res.status(403).json({ error: 'Only the partner, team captain, or host can deactivate this rotation.' });
    }
    const inactiveRole = role || (String(req.body?.inactiveRole || '') === 'partner' ? 'partner' : 'primary');
    const inactiveAt = new Date().toISOString();
    onCall.status = 'Inactive';
    onCall.inactiveRole = inactiveRole;
    onCall.inactiveAt = inactiveAt;
    onCall.inactiveReason = reason || 'Partner became inactive.';
    onCall.remainingPartnerAlertedAt = inactiveAt;
    onCall.hostAlertedAt = inactiveAt;
    onCall.rotationHistory = [
      ...(onCall.rotationHistory || []),
      {
        id: uid('orh'),
        type: 'Partner Inactive',
        message: `The ${inactiveRole === 'primary' ? 'primary partner' : 'on-call partner'} dropped out or became inactive. The remaining partner and host have been alerted.`,
        actorRole: isCaptainOrHost ? 'host' : inactiveRole,
        affectedRole: inactiveRole === 'primary' ? 'partner' : 'primary',
        createdAt: inactiveAt,
      },
    ];

    const remainingEmail =
      inactiveRole === 'primary' ? onCall.partnerEmail : player.email;
    const remainingName =
      inactiveRole === 'primary' ? onCall.partnerName : player.name;
    const hostEmail = league?.hostEmail;
    for (const recipient of [
      { email: remainingEmail, name: remainingName, subject: 'Your on-call rotation partner is inactive' },
      ...(hostEmail ? [{ email: hostEmail, name: 'League Host', subject: 'On-call rotation partner inactive alert' }] : []),
    ]) {
      try {
        await sendAppEmail({
          to: recipient.email,
          subject: recipient.subject,
          html: `<p>Hi ${escapeHtml(recipient.name)},</p><p>An on-call rotation in <strong>${escapeHtml(league?.name || 'the league')}</strong> changed status to inactive.</p><p>${escapeHtml(onCall.inactiveReason)}</p><p>Please review coverage and team roster status in the league.</p>`,
        });
      } catch (error) {
        console.error(`Unable to send inactive on-call alert to ${recipient.email}.`, error);
      }
    }
    saveDatabase(db);
    return res.json({ db, onCallPartner: onCall });
  });

  // Free Agent Friend Invites (Pay for Both: $250 self + $250 friend = $500 total when friend accepts)
  app.post('/api/free-agents/:playerId/invite-friend', (req, res) => {
    const inviter = db.players.find((p) => p.id === req.params.playerId);
    if (!inviter) return res.status(404).json({ error: 'Free agent player not found' });
    const league = db.leagues.find((l) => l.id === inviter.leagueId);
    if (!league) return res.status(404).json({ error: 'League not found' });

    const { friendName, friendEmail, friendGender, friendPosition } = req.body as {
      friendName: string;
      friendEmail?: string;
      friendGender?: 'Male' | 'Female';
      friendPosition?: Player['position'];
    };
    if (!friendName?.trim()) {
      return res.status(400).json({ error: 'Friend name is required' });
    }

    const selfPaid = inviter.registrationPaidAmount ?? league.entryFeeSolo;
    const friendFee = league.entryFeeSolo;
    const invite: FreeAgentFriendInvite = {
      id: uid('fainv'),
      leagueId: league.id,
      leagueName: league.name,
      inviterPlayerId: inviter.id,
      inviterName: inviter.name,
      inviterTeamId: inviter.teamId,
      friendName: friendName.trim(),
      friendEmail: friendEmail?.trim() || undefined,
      friendGender: friendGender === 'Female' ? 'Female' : 'Male',
      friendPosition: friendPosition || 'MID',
      selfFee: league.entryFeeSolo,
      friendFee,
      totalIfAccepted: selfPaid + friendFee,
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };
    db.freeAgentInvites.unshift(invite);
    saveDatabase(db);
    res.json({ db, invite });
  });

  app.post('/api/free-agent-invites/:id/respond', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const invite = db.freeAgentInvites.find((i) => i.id === req.params.id);
    if (!invite) return res.status(404).json({ error: 'Friend invite not found' });
    if (invite.status !== 'Pending') return res.status(400).json({ error: 'Friend invite already processed' });
    const inviter = db.players.find((player) => player.id === invite.inviterPlayerId);
    if (!inviter) return res.status(404).json({ error: 'Inviting free agent not found.' });
    if (inviter.email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Only the inviting player can respond to this friend invite.' });
    }
    const { decision } = req.body as { decision: 'Accepted' | 'Declined' };
    if (decision !== 'Accepted' && decision !== 'Declined') {
      return res.status(400).json({ error: 'Choose whether to accept or decline this friend invite.' });
    }
    if (decision === 'Declined') {
      invite.status = 'Declined';
      saveDatabase(db);
      return res.json({ db, invite });
    }
    const league = db.leagues.find((l) => l.id === invite.leagueId);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    if (
      inviter.registrationStatus !== 'Complete' ||
      (inviter.registrationPaidAmount ?? 0) < invite.selfFee
    ) {
      return res.status(409).json({ error: 'Complete your own registration payment before accepting a friend invite.' });
    }
    if (invite.friendFee <= 0) {
      try {
        const result = acceptFreeAgentFriendInvite(invite);
        saveDatabase(db);
        return res.json({ db, invite, ...result });
      } catch (error) {
        return res.status(409).json({
          error: error instanceof Error ? error.message : 'Could not accept friend invite.',
        });
      }
    }

    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    try {
      const routing = await registrationPaymentRouting(league, invite.friendFee);
      if (invite.checkoutSessionId) {
        const previousSession = await paymentClient.checkout.sessions.retrieve(invite.checkoutSessionId);
        if (previousSession.status === 'open' && previousSession.url) {
          const sameRouting =
            previousSession.metadata?.stripeDestinationAccountId ===
              routing.metadata.stripeDestinationAccountId &&
            previousSession.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents;
          if (sameRouting) return res.json({ checkoutUrl: previousSession.url });
          await paymentClient.checkout.sessions.expire(previousSession.id);
        }
        if (previousSession.status === 'complete') {
          return res.status(409).json({ error: 'Payment is processing. Refresh your registration shortly.' });
        }
      }
      const session = await paymentClient.checkout.sessions.create({
        mode: 'payment',
        payment_intent_data: { ...routing.paymentIntentData, capture_method: 'automatic' },
        customer_email: identity.email,
        allowed_payment_method_types: ['card'],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
              unit_amount: Math.round(invite.friendFee * 100),
              product_data: { name: `${league.name} friend registration` },
            },
          },
        ],
        metadata: {
          purpose: 'free_agent_friend_payment',
          inviteId: invite.id,
          inviterPlayerId: inviter.id,
          ...routing.metadata,
        },
        success_url: `${appBaseUrl()}/programs?registrationPayment=success`,
        cancel_url: `${appBaseUrl()}/programs?registrationPayment=cancelled`,
      });
      if (!session.url) throw new Error('Stripe did not return a friend registration payment URL.');
      invite.checkoutSessionId = session.id;
      saveDatabase(db);
      return res.json({ checkoutUrl: session.url });
    } catch (error) {
      console.error(`Unable to create friend registration Checkout session for invite ${invite.id}.`, error);
      return res.status(502).json({
        error: registrationPaymentErrorMessage(error, 'Could not start secure friend registration payment. Please try again.'),
      });
    }
  });

  app.post('/api/players/:id/complete-payment', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const player = db.players.find((p) => p.id === req.params.id);
    if (!player) return res.status(404).json({ error: 'Player not found.' });
    if (player.email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'You can only pay for your own registration.' });
    }
    if (!player.isFreeAgent || player.registrationStatus === 'Complete') {
      return res.status(409).json({ error: 'This player has no unpaid free-agent registration.' });
    }
    const team = db.teams.find((t) => t.id === player.teamId);
    const league = db.leagues.find((l) => l.id === player.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found.' });
    if (!player.name?.trim() || !player.email?.trim() || !player.waiverSigned) {
      return res.status(400).json({ error: 'Required registration info and waiver must be completed before payment.' });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    try {
      const primarySharePaid =
        player.onCallPartner?.primaryPaymentStatus === 'Paid';
      const checkoutUrl = primarySharePaid
        ? undefined
        : await createFreeAgentCheckout(
            paymentClient,
            player,
            team,
            league,
            identity.userId,
            player.onCallPartner ? league.entryFeeSolo / 2 : undefined
          );
      let partnerCheckoutUrl: string | undefined;
      let partnerInviteDeliveryError: string | undefined;
      if (player.onCallPartner) {
        if (player.onCallPartner.partnerPaymentStatus !== 'Paid') {
          partnerCheckoutUrl = await createOnCallPartnerCheckout(
            paymentClient,
            player,
            team,
            league
          );
        }
        try {
          if (partnerCheckoutUrl) {
            await sendAppEmail({
              to: player.onCallPartner.partnerEmail,
              subject: 'Your Ball Out Soccer on-call partner payment link',
              html: `<p>Hi ${escapeHtml(player.onCallPartner.partnerName)},</p><p>${escapeHtml(player.name)} added you as their on-call partner for <strong>${escapeHtml(league.name)}</strong>.</p><p><a href="${partnerCheckoutUrl}">Pay your on-call partner share</a></p>`,
            });
          }
        } catch (emailError) {
          partnerInviteDeliveryError =
            emailError instanceof Error
              ? emailError.message
              : 'The partner payment email could not be delivered.';
          console.error('Unable to email on-call partner payment link.', emailError);
        }
      }
      saveDatabase(db);
      return res.json({
        db,
        player,
        team,
        checkoutUrl,
        partnerCheckoutUrl,
        partnerInviteDeliveryError,
        amountDue: Math.max(
          0,
          (player.onCallPartner ? league.entryFeeSolo / 2 : league.entryFeeSolo) -
            (player.registrationPaidAmount || 0)
        ),
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('processing')) {
        return res.status(409).json({ error: error.message });
      }
      console.error(`Unable to create free-agent checkout for player ${player.id}.`, error);
      return res.status(502).json({
        error: registrationPaymentErrorMessage(error, 'Could not start secure registration payment. Please try again.'),
      });
    }
  });

  // Captain Team Studio ("Make It Yours" + Co-Ed Split + Lineup Board + Jersey #)
  app.patch('/api/teams/:id/studio', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const team = db.teams.find((t) => t.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found' });
    const captain = db.players.find(
      (player) =>
        player.teamId === team.id &&
        player.isCaptain &&
        player.email.trim().toLowerCase() === identity.email
    );
    if (!captain) {
      return res.status(403).json({ error: 'Only this team’s verified roster captain can update Team Studio.' });
    }

    const {
      name,
      tag,
      kitColor,
      kitColorName,
      awayKitColor,
      awayKitColorName,
      badgeStyle,
      badgeUrl,
      bio,
      viceCaptainId,
      jerseyNumbers,
      customMaleCap,
      customFemaleCap,
      autoFlippedCoEd,
      lineupPositions,
      splitTargetPlayers,
    } = req.body as Partial<Team> & { jerseyNumbers?: Record<string, number> };

    if (name !== undefined && name.trim()) team.name = name.trim();
    if (tag !== undefined) team.tag = tag.trim().toUpperCase().slice(0, 4);
    if (kitColor !== undefined) team.kitColor = kitColor;
    if (kitColorName !== undefined) team.kitColorName = kitColorName;
    if (awayKitColor !== undefined) team.awayKitColor = awayKitColor;
    if (awayKitColorName !== undefined) team.awayKitColorName = awayKitColorName;
    if (badgeStyle !== undefined) team.badgeStyle = badgeStyle;
    if (badgeUrl !== undefined) team.badgeUrl = badgeUrl;
    if (bio !== undefined) team.bio = bio;
    if (lineupPositions !== undefined) team.lineupPositions = lineupPositions;
    if (customMaleCap !== undefined) team.customMaleCap = Number(customMaleCap);
    if (customFemaleCap !== undefined) team.customFemaleCap = Number(customFemaleCap);
    if (autoFlippedCoEd !== undefined) team.autoFlippedCoEd = Boolean(autoFlippedCoEd);
    if (splitTargetPlayers !== undefined) {
      team.splitTargetPlayers = Math.max(2, Math.min(22, Number(splitTargetPlayers) || 10));
    }

    if (viceCaptainId !== undefined) {
      team.viceCaptainId = viceCaptainId;
      db.players.forEach((p) => {
        if (p.teamId === team.id) {
          p.isViceCaptain = p.id === viceCaptainId;
        }
      });
    }

    if (jerseyNumbers) {
      for (const [pid, num] of Object.entries(jerseyNumbers)) {
        const pl = db.players.find((p) => p.id === pid && p.teamId === team.id);
        if (pl) pl.jerseyNumber = Math.max(0, Math.min(99, Number(num) || 0));
      }
    }

    saveDatabase(db);
    res.json(db);
  });

  // Team Standby Waitlist & Drop Auto-Promote
  app.post('/api/teams/:id/waitlist', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const team = db.teams.find((t) => t.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found' });
    if (team.registrationUnavailable) {
      return res.status(409).json({ error: 'This team registration is no longer available.' });
    }
    if (team.stripeCustomerId || team.registrationPaymentsRequireStripe) {
      return res.status(409).json({ error: 'This team accepts new players through paid email invitations.' });
    }
    const league = db.leagues.find((entry) => entry.id === team.leagueId);
    if (!league) return res.status(404).json({ error: 'League not found' });
    const { name, email, dateOfBirth, gender, position, waiverSigned, waiverSignatureName } = req.body as {
      name: string;
      email: string;
      dateOfBirth: string;
      gender: 'Male' | 'Female';
      position: Player['position'];
      waiverSigned: boolean;
      waiverSignatureName: string;
    };
    if (!name?.trim() || !email?.trim() || !email.includes('@')) {
      return res.status(400).json({ error: 'A valid name and email are required for the Team Standby Waitlist.' });
    }
    if (email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Standby email must match your verified account email.' });
    }
    if (!isEligibleAdultBirthDate(dateOfBirth)) {
      return res.status(400).json({ error: 'Participants must be 18 or older. Enter a valid date of birth.' });
    }
    if (!waiverSigned || !waiverSignatureName?.trim()) {
      return res.status(400).json({ error: 'A signed waiver is required to join the Team Standby Waitlist.' });
    }
    const fee = Math.max(0, league.entryFeeSolo);
    team.standbyWaitlist = team.standbyWaitlist || [];
    const normalizedEmail = email.trim().toLowerCase();
    const existing = team.standbyWaitlist.find((entry) => entry.email.trim().toLowerCase() === normalizedEmail);
    if (existing?.paymentVerified && (existing.registrationPaidAmount ?? 0) >= fee) {
      return res.status(409).json({ error: 'This email is already on the paid standby waitlist for this team.' });
    }
    const nowIso = new Date().toISOString();
    const entry: TeamStandbyEntry = {
      ...existing,
      id: existing?.id || uid('sb'),
      name: name.trim(),
      email: normalizedEmail,
      dateOfBirth,
      gender: gender === 'Female' ? 'Female' : 'Male',
      position: position || 'MID',
      createdAt: existing?.createdAt || nowIso,
      registrationPaidAmount: 0,
      paymentVerified: fee === 0,
      paidAt: fee === 0 ? nowIso : undefined,
      waiverSignedAt: nowIso,
      waiverSignatureName: waiverSignatureName.trim(),
    };
    if (fee > 0) {
      const paymentClient = requireStripe(res);
      if (!paymentClient) return;
      try {
        const routing = await registrationPaymentRouting(league, fee);
        if (existing?.registrationCheckoutSessionId) {
          const previousSession = await paymentClient.checkout.sessions.retrieve(
            existing.registrationCheckoutSessionId
          );
          if (previousSession.status === 'open' && previousSession.url) {
            const sameRouting =
              previousSession.metadata?.stripeDestinationAccountId ===
                routing.metadata.stripeDestinationAccountId &&
              previousSession.metadata?.platformFeeAmountCents === routing.metadata.platformFeeAmountCents;
            if (sameRouting) return res.json({ db, checkoutUrl: previousSession.url });
            await paymentClient.checkout.sessions.expire(previousSession.id);
          }
          if (previousSession.status === 'complete') {
            return res.status(409).json({ error: 'Payment is processing. Refresh your standby registration shortly.' });
          }
        }
        const session = await paymentClient.checkout.sessions.create({
          mode: 'payment',
          payment_intent_data: { ...routing.paymentIntentData, capture_method: 'automatic' },
          customer_email: normalizedEmail,
          allowed_payment_method_types: ['card'],
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: (process.env.STRIPE_CURRENCY || 'cad').toLowerCase(),
                unit_amount: Math.round(fee * 100),
                product_data: { name: `${league.name} standby registration` },
              },
            },
          ],
          metadata: {
            purpose: 'standby_registration_payment',
            teamId: team.id,
            leagueId: league.id,
            standbyEntryId: entry.id,
            accountEmail: normalizedEmail,
            ...routing.metadata,
          },
          success_url: `${appBaseUrl()}/programs?registrationPayment=success`,
          cancel_url: `${appBaseUrl()}/programs?registrationPayment=cancelled`,
        });
        if (!session.url) throw new Error('Stripe did not return a standby payment URL.');
        entry.registrationCheckoutSessionId = session.id;
        if (existing) Object.assign(existing, entry);
        else team.standbyWaitlist.push(entry);
        saveDatabase(db);
        return res.json({ db, checkoutUrl: session.url });
      } catch (error) {
        console.error('Unable to create standby registration Checkout session.', error);
        return res.status(502).json({
          error: registrationPaymentErrorMessage(error, 'Could not start secure standby payment. Please try again.'),
        });
      }
    }
    if (existing) Object.assign(existing, entry);
    else team.standbyWaitlist.push(entry);
    saveDatabase(db);
    res.json(db);
  });

  app.delete('/api/teams/:id/roster/:playerId', async (req, res) => {
    const team = db.teams.find((t) => t.id === req.params.id);
    const league = db.leagues.find((l) => l.id === team?.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found' });
    if (team.stripeCustomerId) {
      const identity = await verifiedIdentity(req, res);
      if (!identity) return;
      if (team.captainAccountId !== identity.userId) {
        return res.status(403).json({ error: 'Only this team’s verified captain can release roster players.' });
      }
    }
    const target = db.players.find((p) => p.id === req.params.playerId && p.teamId === team.id);
    if (!target) return res.status(404).json({ error: 'Player not found on roster' });
    if (target.isCaptain) {
      return res.status(400).json({ error: 'Cannot drop the primary Team Captain.' });
    }
    if (target.gamesPlayed > 0) {
      return res.status(400).json({ error: 'Only players who have not played a game this season can be released.' });
    }

    db.players = db.players.filter((p) => p.id !== target.id);
    markTeamRosterChanged(team);
    const gamesRemaining = db.matches.filter(
      (match) =>
        match.leagueId === league.id &&
        match.status === 'Scheduled' &&
        (match.stage === 'Regular' || match.stage === 'Group') &&
        (match.homeTeamId === team.id || match.awayTeamId === team.id)
    ).length;

    // Check standby waitlist for first eligible replacement
    let promotedName: string | null = null;
    let opening: TeamRosterOpening | undefined;
    const waitlist = team.standbyWaitlist || [];
    const currentRoster = db.players.filter((p) => p.teamId === team.id);
    const rosterWithReservations = teamRosterWithReservations(team.id);
    const promoIdx = team.stripeCustomerId
      ? -1
      : waitlist.findIndex(
          (w) =>
            isEligibleAdultBirthDate(w.dateOfBirth) &&
            Boolean(w.waiverSignedAt && w.waiverSignatureName?.trim()) &&
            (league.entryFeeSolo <= 0 ||
              (w.paymentVerified === true &&
                (w.registrationPaidAmount ?? 0) >= league.entryFeeSolo)) &&
            evaluateTeamRosterAddition(team, league, rosterWithReservations, w.gender).allowed
        );
    if (promoIdx >= 0) {
      const [promoted] = waitlist.splice(promoIdx, 1);
      const nowIso = new Date().toISOString();
      db.players.push({
        id: uid('pl'),
        name: promoted.name,
        email: promoted.email,
        dateOfBirth: promoted.dateOfBirth,
        teamId: team.id,
        leagueId: team.leagueId,
        position: promoted.position,
        gender: promoted.gender,
        jerseyNumber: currentRoster.length + 5,
        skillRating: league.skillLevel,
        isCaptain: false,
        gamesPlayed: 0,
        goals: 0,
        assists: 0,
        cleanSheets: 0,
        wins: 0,
        yellowCards: 0,
        redCards: 0,
        suspendedNextMatch: false,
        motmAwards: 0,
        joinedTeamAt: nowIso,
        lastMarketActionAt: nowIso,
        marketListing: null,
        loansUsedThisSeason: 0,
        activeLoanId: null,
        waiverSigned: true,
        waiverSignedAt: promoted.waiverSignedAt || promoted.paidAt || nowIso,
        waiverSignatureName: promoted.waiverSignatureName || promoted.name,
        isFreeAgent: true,
        registrationPaidAmount: promoted.registrationPaidAmount,
        registrationPaymentIntentId: promoted.registrationPaymentIntentId,
        registrationStatus:
          (promoted.registrationPaidAmount ?? 0) >= league.entryFeeSolo ? 'Complete' : 'Pending Payment',
        registrationCompletedAt:
          (promoted.registrationPaidAmount ?? 0) >= league.entryFeeSolo ? nowIso : undefined,
      });
      promotedName = promoted.name;
      db.doneDeals.unshift({
        id: uid('dd'),
        leagueId: team.leagueId,
        kind: 'free_agent',
        summary: `Waitlist Auto-Promote: ${promoted.name} joined ${team.name}`,
        details: `Paid standby player promoted automatically after ${target.name} opened a roster slot. Fee paid: $${promoted.registrationPaidAmount ?? 0}.`,
        timestamp: nowIso,
      });
    } else if (gamesRemaining >= 4) {
      db.rosterOpenings = db.rosterOpenings || [];
      opening = db.rosterOpenings.find(
        (entry) => entry.teamId === team.id && entry.status === 'Open'
      );
      const rosterLimit = Math.min(team.rosterLimit || league.rosterMaxCap, league.rosterMaxCap || 22);
      const replacementGender = target.gender === 'Female' ? 'Female' : 'Male';
      const openingRoster = teamRosterWithReservations(team.id, undefined, opening?.id);
      if (
        openingRoster.length < rosterLimit &&
        evaluateTeamRosterAddition(team, league, openingRoster, replacementGender).allowed
      ) {
        if (opening) {
          opening.playersNeeded = (opening.playersNeeded ?? 1) + 1;
          opening.gamesRemaining = gamesRemaining;
        } else {
        opening = {
          id: uid('open'),
          leagueId: league.id,
          teamId: team.id,
          teamName: team.name,
          position: target.position,
          gender: target.gender === 'Female' ? 'Female' : 'Male',
          fee: Math.round((team.totalFee / Math.max(1, team.splitTargetPlayers)) * 100) / 100,
          playersNeeded: 1,
          playersJoined: 0,
          filledPlayerIds: [],
          gamesRemaining,
          status: 'Open',
          createdAt: new Date().toISOString(),
        };
        db.rosterOpenings.push(opening);
        }
      }
    }

    setTeamConfirmation(team, league);
    const capacityWaitlistNotification =
      isPickupTournamentFormat(league.tournamentEventFormat)
        ? await notifyCapacityWaitlistForLeague(league, target.position)
        : 'none';
    saveDatabase(db);
    res.json({ db, promotedName, opening, capacityWaitlistNotification });
  });

  app.post('/api/roster-openings/:id/join', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const openings = db.rosterOpenings || [];
    const opening = openings.find((entry) => entry.id === req.params.id);
    if (!opening || opening.status !== 'Open') {
      return res.status(404).json({ error: 'This replacement spot is no longer available.' });
    }
    const team = db.teams.find((entry) => entry.id === opening.teamId);
    const league = db.leagues.find((entry) => entry.id === opening.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found.' });
    const gamesRemaining = remainingTeamGames(team.id, league.id);
    if (gamesRemaining < 4) {
      opening.status = 'Closed';
      saveDatabase(db);
      return res.status(400).json({ error: 'Replacement registration closes when fewer than 4 games remain.' });
    }

    const { name, email, dateOfBirth, position, gender, waiverSigned, waiverSignatureName } = req.body as {
        name: string;
        email: string;
        dateOfBirth: string;
        position?: Player['position'];
        gender?: 'Male' | 'Female';
        waiverSigned: boolean;
        waiverSignatureName: string;
      };
    const normalizedEmail = email?.trim().toLowerCase();
    if (!name?.trim() || !normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Player name and a valid account email are required.' });
    }
    if (normalizedEmail !== identity.email) {
      return res.status(403).json({ error: 'Apply using the email address on your verified account.' });
    }
    if (!isEligibleAdultBirthDate(dateOfBirth)) {
      return res.status(400).json({ error: 'Participants must be 18 or older. Enter a valid date of birth.' });
    }
    if (opening.fee > 0 && !team.stripeCustomerId) {
      return res.status(409).json({ error: 'This paid replacement spot is not configured for secure payment.' });
    }
    if (!waiverSigned || !waiverSignatureName?.trim()) {
      return res.status(400).json({ error: 'Digital liability waiver signature is required.' });
    }
    if (gender && gender !== opening.gender) {
      return res.status(400).json({ error: `This roster opening is for ${opening.gender} players.` });
    }
    const playerGender = opening.gender;
    const existingPlayer = db.players.find(
      (player) => player.leagueId === league.id && player.email.trim().toLowerCase() === identity.email
    );
    if (existingPlayer && existingPlayer.teamId !== team.id && !existingPlayer.isFreeAgent) {
      return res.status(409).json({ error: 'Players on another team must use the transfer request process.' });
    }
    if (existingPlayer?.teamId === team.id) {
      return res.status(409).json({ error: 'You are already on this team.' });
    }
    if (existingPlayer?.activeLoanId) {
      return res.status(409).json({ error: 'Players on an active loan cannot apply to join another team.' });
    }
    const priorApplication = db.teamInvites.find(
      (invite) =>
        invite.source === 'open-roster-application' &&
        invite.teamId === team.id &&
        invite.invitedEmail?.trim().toLowerCase() === identity.email &&
        invite.status === 'Pending'
    );
    if (priorApplication) {
      return res.status(409).json({ error: 'You already have a pending request to join this team.' });
    }
    const openingInvites = db.teamInvites.filter(
      (invite) =>
        invite.rosterOpeningId === opening.id &&
        (invite.source === 'open-roster' || invite.source === 'open-roster-application') &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
    );
    if (
      (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) + openingInvites.length >=
      Math.max(1, opening.playersNeeded ?? 1)
    ) {
      return res.status(409).json({ error: 'All spots for this roster opening are awaiting a response.' });
    }
    const simulatedRoster = teamRosterWithReservations(team.id, undefined, opening.id);
    const evaluation = evaluateTeamRosterAddition(team, league, simulatedRoster, playerGender);
    if (!evaluation.allowed) {
      if (evaluation.reason.startsWith('Team roster is full')) {
        opening.status = 'Closed';
        saveDatabase(db);
      }
      return res.status(400).json({ error: evaluation.reason });
    }
    const application: TeamInvite = {
      id: uid('app'),
      teamId: team.id,
      teamName: team.name,
      leagueId: league.id,
      leagueName: league.name,
      invitedPlayerId: existingPlayer?.id,
      applicantPlayerId: existingPlayer?.id,
      invitedName: name.trim(),
      invitedEmail: identity.email,
      invitedDateOfBirth: dateOfBirth,
      invitedGender: playerGender,
      position: position || opening.position,
      isPaidInFullFreeJoin: opening.fee === 0,
      status: 'Pending',
      createdAt: new Date().toISOString(),
      source: 'open-roster-application',
      rosterOpeningId: opening.id,
      waiverSignatureName: waiverSignatureName.trim(),
      waiverSignedAt: new Date().toISOString(),
      feeDue: opening.fee,
    };
    db.teamInvites.unshift(application);
    saveDatabase(db);
    res.json({ db, application });
  });

  app.post('/api/roster-applications/:id/respond', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const application = db.teamInvites.find(
      (entry) => entry.id === req.params.id && entry.source === 'open-roster-application'
    );
    if (!application) return res.status(404).json({ error: 'Roster application not found.' });
    if (application.status !== 'Pending') {
      return res.status(409).json({ error: 'This roster application has already been processed.' });
    }
    const team = db.teams.find((entry) => entry.id === application.teamId);
    const league = db.leagues.find((entry) => entry.id === application.leagueId);
    const opening = (db.rosterOpenings || []).find(
      (entry) => entry.id === application.rosterOpeningId && entry.teamId === application.teamId
    );
    if (!team || !league || !opening) {
      return res.status(404).json({ error: 'Team, league, or roster opening not found.' });
    }
    if (!isEligibleAdultBirthDate(application.invitedDateOfBirth) || !application.waiverSignatureName?.trim()) {
      return res.status(409).json({ error: 'The applicant must meet the 18+ age requirement and sign the digital waiver.' });
    }
    const captain = db.players.find(
      (player) =>
        player.teamId === team.id &&
        player.isCaptain &&
        player.email.trim().toLowerCase() === identity.email
    );
    if (!captain) {
      return res.status(403).json({ error: 'Only this team’s verified captain can review roster applications.' });
    }
    const { decision } = req.body as { decision: 'accept' | 'decline' };
    if (decision !== 'accept' && decision !== 'decline') {
      return res.status(400).json({ error: 'Choose whether to accept or decline this application.' });
    }
    if (decision === 'decline') {
      application.status = 'Declined';
      saveDatabase(db);
      return res.json({ db });
    }
    const otherOpeningReservations = db.teamInvites.filter(
      (entry) =>
        entry.id !== application.id &&
        entry.rosterOpeningId === opening.id &&
        (entry.source === 'open-roster' || entry.source === 'open-roster-application') &&
        (entry.status === 'Pending' || entry.status === 'Payment Pending')
    ).length;
    if (
      opening.status !== 'Open' ||
      (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) + otherOpeningReservations >=
        Math.max(1, opening.playersNeeded ?? 1) ||
      remainingTeamGames(team.id, league.id) < 4
    ) {
      return res.status(409).json({ error: 'This roster opening is no longer available for approval.' });
    }
    const player = application.applicantPlayerId
      ? db.players.find((entry) => entry.id === application.applicantPlayerId)
      : db.players.find(
          (entry) =>
            entry.leagueId === league.id &&
            entry.email.trim().toLowerCase() === application.invitedEmail?.trim().toLowerCase()
        );
    if (player && player.teamId !== team.id && !player.isFreeAgent) {
      return res.status(409).json({ error: 'The applicant joined another team and must use the transfer process.' });
    }
    if (player?.activeLoanId) {
      return res.status(409).json({ error: 'The applicant is on an active loan and cannot join this team yet.' });
    }
    const roster = db.players.filter((entry) => entry.teamId === team.id);
    const simulatedRoster = teamRosterWithReservations(
      team.id,
      application.id,
      application.rosterOpeningId
    );
    const evaluation = evaluateTeamRosterAddition(team, league, simulatedRoster, application.invitedGender);
    if (!evaluation.allowed) {
      return res.status(409).json({ error: evaluation.reason });
    }

    const now = new Date().toISOString();
    if (opening.fee > 0) {
      if (!team.stripeCustomerId || !stripe) {
        return res.status(503).json({ error: 'Secure payment is not available for this replacement spot.' });
      }
      if (!isSmtpConfigured()) {
        return res.status(503).json({ error: 'Invitation email delivery is not configured.' });
      }
      const invite: TeamInvite = {
        id: uid('inv'),
        teamId: team.id,
        teamName: team.name,
        leagueId: league.id,
        leagueName: league.name,
        invitedPlayerId: application.applicantPlayerId,
        invitedName: application.invitedName,
        invitedEmail: application.invitedEmail,
        invitedDateOfBirth: application.invitedDateOfBirth,
        invitedGender: application.invitedGender,
        position: application.position,
        isPaidInFullFreeJoin: false,
        status: 'Pending',
        createdAt: now,
        source: 'open-roster',
        rosterOpeningId: opening.id,
        feeDue: opening.fee,
        waiverSignatureName: application.waiverSignatureName,
        waiverSignedAt: application.waiverSignedAt,
      };
      db.teamInvites.unshift(invite);
      try {
        const inviteUrl = `${appBaseUrl()}/programs?invite=${encodeURIComponent(invite.id)}`;
        await sendAppEmail({
          to: invite.invitedEmail || '',
          subject: `Replacement roster invitation from ${team.name}`,
          html: `<p>Hi ${escapeHtml(invite.invitedName)},</p><p>Your application to replace an inactive player on ${escapeHtml(team.name)} in ${escapeHtml(league.name)} was approved. The remaining registration balance is $${opening.fee.toFixed(2)}.</p><p><a href="${inviteUrl}">Review invitation and payment</a></p>`,
        });
        invite.emailSentAt = now;
        application.status = 'Accepted';
        saveDatabase(db);
        return res.json({ db, application, invite });
      } catch (error) {
        invite.status = 'Declined';
        saveDatabase(db);
        console.error(`SMTP delivery failed for replacement roster invite ${invite.id}.`, error);
        return res.status(502).json({
          error: 'The application was approved but the payment invitation email failed. Check SMTP configuration and try again.',
          db,
        });
      }
    }

    const previousTeam = player ? db.teams.find((entry) => entry.id === player.teamId) : undefined;
    const joiningPlayer: Player = player || {
      id: uid('pl'),
      name: application.invitedName,
      email: application.invitedEmail || '',
      dateOfBirth: application.invitedDateOfBirth,
      teamId: team.id,
      leagueId: league.id,
      position: application.position,
      gender: application.invitedGender,
      jerseyNumber: roster.length + 1,
      skillRating: league.skillLevel,
      isCaptain: false,
      gamesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      wins: 0,
      yellowCards: 0,
      redCards: 0,
      suspendedNextMatch: false,
      motmAwards: 0,
      joinedTeamAt: now,
      lastMarketActionAt: now,
      marketListing: null,
      loansUsedThisSeason: 0,
      activeLoanId: null,
      waiverSigned: true,
      waiverSignedAt: now,
      waiverSignatureName: application.waiverSignatureName || application.invitedName,
      registrationPaidAmount: 0,
      registrationStatus: 'Complete',
      registrationCompletedAt: now,
    };
    if (!player) db.players.push(joiningPlayer);
    joiningPlayer.teamId = team.id;
    joiningPlayer.leagueId = league.id;
    joiningPlayer.isFreeAgent = false;
    joiningPlayer.isCaptain = false;
    joiningPlayer.isViceCaptain = false;
    joiningPlayer.joinedTeamAt = now;
    joiningPlayer.lastMarketActionAt = now;
    joiningPlayer.marketListing = null;
    joiningPlayer.waiverSigned = true;
    joiningPlayer.waiverSignedAt = now;
    joiningPlayer.waiverSignatureName = application.waiverSignatureName || application.invitedName;
    joiningPlayer.registrationStatus = 'Complete';
    joiningPlayer.registrationCompletedAt = now;
    joiningPlayer.registrationPaidAmount = 0;
    joiningPlayer.jerseyNumber = roster.length + 1;

    releaseReplacedPlayer(opening, team, now);
    if (previousTeam && previousTeam.id !== team.id) markTeamRosterChanged(previousTeam, now);
    markTeamRosterChanged(team, now);
    setTeamConfirmation(team, league);
    opening.playersJoined = (opening.playersJoined ?? (opening.filledByPlayerId ? 1 : 0)) + 1;
    opening.filledPlayerIds = [...(opening.filledPlayerIds || []), joiningPlayer.id];
    opening.status =
      opening.playersJoined >= Math.max(1, opening.playersNeeded ?? 1) ? 'Filled' : 'Open';
    opening.filledByPlayerId = opening.filledPlayerIds[0];
    application.invitedPlayerId = joiningPlayer.id;
    application.status = 'Accepted';
    db.doneDeals.unshift({
      id: uid('dd'),
      leagueId: league.id,
      kind: 'free_agent',
      summary: `${joiningPlayer.name} joined ${team.name} as a replacement`,
      details: 'Player application approved by the team captain.',
      timestamp: now,
    });
    saveDatabase(db);
    res.json({ db });
  });

  app.post('/api/teams/:id/captain-contribution', (req, res) => {
    const team = db.teams.find((entry) => entry.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found.' });
    if (team.stripeCustomerId || team.registrationPaymentsRequireStripe) {
      return res.status(403).json({ error: 'Stripe-managed registration payments can only be recorded by verified payment events.' });
    }
    const league = db.leagues.find((entry) => entry.id === team.leagueId);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const { playerId, amount } = req.body as { playerId: string; amount: number };
    const captain = db.players.find(
      (player) => player.id === playerId && player.teamId === team.id && player.isCaptain
    );
    if (!captain) return res.status(403).json({ error: 'Only the team captain can cover the balance.' });
    const balanceDue = Math.max(0, Math.round((team.totalFee - team.amountPaid) * 100) / 100);
    const contribution = Number(amount);
    if (!Number.isFinite(contribution) || contribution <= 0 || contribution > team.totalFee) {
      return res.status(400).json({ error: `Enter an amount greater than $0 and no more than the $${team.totalFee} team fee.` });
    }
    const appliedToFee = Math.min(balanceDue, contribution);
    const excessCredit = Math.max(0, contribution - appliedToFee);
    team.amountPaid = Math.min(team.totalFee, Math.round((team.amountPaid + appliedToFee) * 100) / 100);
    team.captainContribution = (team.captainContribution || 0) + contribution;
    team.leagueCreditBalance = (team.leagueCreditBalance || 0) + excessCredit;
    if (team.amountPaid >= team.totalFee) {
      team.registrationStatus = 'Complete';
      team.registrationCompletedAt = team.registrationCompletedAt || new Date().toISOString();
    }
    setTeamConfirmation(team, league);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/teams/:id/roster-openings', async (req, res) => {
    const team = db.teams.find((entry) => entry.id === req.params.id);
    const league = db.leagues.find((entry) => entry.id === team?.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found.' });
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (team.registrationUnavailable) {
      return res.status(409).json({ error: 'This team registration is no longer available.' });
    }
    if (team.stripeCustomerId) {
      if (team.captainAccountId !== identity.userId) {
        return res.status(403).json({ error: 'Only this team’s verified captain can post roster requests.' });
      }
      if (!requireStripe(res)) return;
    }
    const { playerId, playersNeeded, fee, feeHandling, position, gender, replacementPlayerId } = req.body as {
      playerId?: string;
      playersNeeded: number;
      fee: number;
      feeHandling?: 'remaining-balance' | 'free';
      position?: Player['position'];
      gender?: 'Male' | 'Female';
      replacementPlayerId?: string;
    };
    const selectedFeeHandling = feeHandling === 'free' ? 'free' : 'remaining-balance';
    const slotFee = selectedFeeHandling === 'free' ? 0 : Number(fee);
    const requestingCaptain = playerId
      ? db.players.find((player) => player.id === playerId && player.teamId === team.id && player.isCaptain)
      : undefined;
    const isHost = canManageLeague(identity, league.id);
    if ((!requestingCaptain || requestingCaptain.email.trim().toLowerCase() !== identity.email) && !isHost) {
      return res.status(403).json({ error: 'Only the team captain can post roster openings.' });
    }
    if (
      team.amountPaid < team.totalFee &&
      !(replacementPlayerId && selectedFeeHandling === 'remaining-balance' && slotFee > 0)
    ) {
      return res.status(400).json({ error: 'The captain must cover the remaining team fee before posting open spots.' });
    }
    const gamesRemaining = remainingTeamGames(team.id, league.id);
    if (gamesRemaining < 4) {
      return res.status(400).json({ error: 'Roster requests require at least 4 scheduled games to remain.' });
    }
    const rosterLimit = Math.min(team.rosterLimit || league.rosterMaxCap, league.rosterMaxCap || 22);
    const simulatedRoster = teamRosterWithReservations(team.id);
    let replacedPlayer: Player | undefined;
    if (replacementPlayerId) {
      replacedPlayer = db.players.find(
        (player) => player.id === replacementPlayerId && player.teamId === team.id
      );
      if (!replacedPlayer || !canReplaceInactivePlayer(replacedPlayer, team, league)) {
        return res.status(409).json({
          error: 'Only a player with no appearances after a completed week, or two consecutive un-RSVP’d matches, can be replaced.',
        });
      }
      if (
        (db.rosterOpenings || []).some(
          (opening) => opening.replacementPlayerId === replacedPlayer?.id && opening.status === 'Open'
        )
      ) {
        return res.status(409).json({ error: 'A replacement request is already open for this roster slot.' });
      }
      const targetIndex = simulatedRoster.findIndex((entry) => entry.gender === replacedPlayer?.gender);
      if (targetIndex >= 0) simulatedRoster.splice(targetIndex, 1);
    }
    const slotsAvailable = rosterLimit - simulatedRoster.length;
    const requestedSlots = Math.floor(Number(playersNeeded));
    if (!Number.isInteger(requestedSlots) || requestedSlots < 1 || requestedSlots > slotsAvailable) {
      return res.status(400).json({ error: `Choose between 1 and ${Math.max(0, slotsAvailable)} available roster spots.` });
    }
    if (!Number.isFinite(slotFee) || slotFee < 0 || slotFee > league.entryFeeTeam) {
      return res.status(400).json({ error: `Enter a slot fee from $0 to $${league.entryFeeTeam}.` });
    }
    if (slotFee > 0 && !team.stripeCustomerId) {
      return res.status(400).json({ error: 'Connect Stripe to collect a replacement player’s remaining balance.' });
    }
    const selectedGender = gender === 'Female' ? 'Female' : 'Male';
    const roster = db.players.filter((player) => player.teamId === team.id);
    const captain = roster.find((player) => player.isCaptain) || roster[0];
    if (!captain) return res.status(400).json({ error: 'A team captain is required before requesting roster spots.' });
    let eligibleSlots = true;
    for (let index = 0; index < requestedSlots; index += 1) {
      const evaluation = evaluateTeamRosterAddition(team, league, simulatedRoster, selectedGender);
      if (!evaluation.allowed) {
        eligibleSlots = false;
        break;
      }
      simulatedRoster.push({ gender: selectedGender });
    }
    if (!eligibleSlots) {
      return res.status(400).json({ error: 'The requested spots exceed this team’s roster or co-ed limits.' });
    }
    const opening: TeamRosterOpening = {
      id: uid('open'),
      leagueId: league.id,
      teamId: team.id,
      teamName: team.name,
      position: position || 'MID',
      gender: selectedGender,
      fee: slotFee,
      playersNeeded: requestedSlots,
      playersJoined: 0,
      filledPlayerIds: [],
      gamesRemaining,
      status: 'Open',
      createdAt: new Date().toISOString(),
      replacementPlayerId: replacedPlayer?.id,
      feeHandling: selectedFeeHandling,
    };
    db.rosterOpenings = db.rosterOpenings || [];
    db.rosterOpenings.unshift(opening);
    saveDatabase(db);
    res.json({ db, opening });
  });

  app.delete('/api/roster-openings/:id', async (req, res) => {
    const opening = (db.rosterOpenings || []).find((entry) => entry.id === req.params.id);
    if (!opening) return res.status(404).json({ error: 'Roster request not found.' });
    const { playerId } = req.body as { playerId: string };
    const team = db.teams.find((entry) => entry.id === opening.teamId);
    if (!team) return res.status(404).json({ error: 'Team not found.' });
    if (team.stripeCustomerId) {
      const identity = await verifiedIdentity(req, res);
      if (!identity) return;
      if (team.captainAccountId !== identity.userId) {
        return res.status(403).json({ error: 'Only this team’s verified captain can remove roster requests.' });
      }
    }
    if (!db.players.some((player) => player.id === playerId && player.teamId === opening.teamId && player.isCaptain)) {
      return res.status(403).json({ error: 'Only the team captain can remove this request.' });
    }
    opening.status = 'Closed';
    db.teamInvites.forEach((invite) => {
      if (
        invite.rosterOpeningId === opening.id &&
        (invite.status === 'Pending' || invite.status === 'Payment Pending')
      ) {
        invite.status = 'Declined';
      }
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/teams/:id/market-listing', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const team = db.teams.find((entry) => entry.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found.' });
    const { action, playerId, positionNeeded } = req.body as {
      action: 'list' | 'unlist';
      playerId: string;
      positionNeeded?: Player['position'];
    };
    if (action !== 'list' && action !== 'unlist') {
      return res.status(400).json({ error: 'Choose whether to post or remove the team position need.' });
    }
    const captain = db.players.find(
      (player) =>
        player.id === playerId &&
        player.teamId === team.id &&
        player.isCaptain &&
        player.email.trim().toLowerCase() === identity.email
    );
    if (!captain) return res.status(403).json({ error: 'Only this team’s verified captain can post its position need.' });
    if (action === 'unlist') {
      team.teamMarketListing = null;
    } else {
      const requestedPosition = (['GK', 'DEF', 'MID', 'FWD'] as Player['position'][]).find(
        (position) => position === positionNeeded
      );
      if (!requestedPosition) {
        return res.status(400).json({ error: 'Choose the position your team needs.' });
      }
      team.teamMarketListing = {
        positionNeeded: requestedPosition,
        listedAt: new Date().toISOString(),
      };
    }
    saveDatabase(db);
    res.json(db);
  });

  // Friend Invites & Free-Agent Recruiting Pool
  app.post('/api/teams/:id/invite', (req, res) => {
    const team = db.teams.find((t) => t.id === req.params.id);
    const league = db.leagues.find((l) => l.id === team?.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found' });
    if (team.registrationUnavailable) {
      return res.status(409).json({ error: 'This team registration is no longer available.' });
    }
    if (team.stripeCustomerId) {
      return res.status(403).json({ error: 'Use the paid roster invitation flow for this team.' });
    }

    const {
      invitedPlayerId,
      invitedName,
      invitedEmail,
      invitedGender,
      position,
      invitedByPlayerId,
    } = req.body as {
      invitedPlayerId?: string;
      invitedName: string;
      invitedEmail?: string;
      invitedGender?: 'Male' | 'Female';
      position?: Player['position'];
      invitedByPlayerId?: string;
    };

    const requester = invitedByPlayerId
      ? db.players.find((player) => player.id === invitedByPlayerId && player.teamId === team.id)
      : undefined;
    if (invitedByPlayerId && !requester) {
      return res.status(403).json({ error: 'The requester must be a player on this team.' });
    }
    const freeAgent = invitedPlayerId
      ? db.players.find((p) => p.id === invitedPlayerId)
      : invitedEmail
        ? db.players.find(
            (player) =>
              player.leagueId === league.id &&
              player.email.toLowerCase() === invitedEmail.trim().toLowerCase()
          )
      : undefined;
    const finalGender: 'Male' | 'Female' =
      freeAgent?.gender === 'Female' || invitedGender === 'Female' ? 'Female' : 'Male';
    const rosterWithReservations = teamRosterWithReservations(team.id);
    const evalRes = evaluateTeamRosterAddition(team, league, rosterWithReservations, finalGender);
    if (!evalRes.allowed) {
      return res.status(400).json({ error: evalRes.reason });
    }

    const isPaidInFull = team.amountPaid >= team.totalFee;
    const invite: TeamInvite = {
      id: uid('inv'),
      teamId: team.id,
      teamName: team.name,
      leagueId: league.id,
      leagueName: league.name,
      invitedPlayerId: freeAgent?.id,
      invitedByPlayerId: requester?.id,
      invitedByName: requester?.name,
      invitedName: freeAgent?.name || invitedName || 'Invited Friend',
      invitedEmail: freeAgent?.email || invitedEmail,
      invitedGender: finalGender,
      position: freeAgent?.position || position || 'MID',
      isPaidInFullFreeJoin: isPaidInFull,
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };
    db.teamInvites.unshift(invite);
    saveDatabase(db);
    res.json({ db, invite });
  });

  app.post('/api/invites/:id/respond', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const invite = db.teamInvites.find((i) => i.id === req.params.id);
    if (!invite) return res.status(404).json({ error: 'Invite not found' });
    if (
      invite.source === 'program-registration' ||
      invite.source === 'open-roster' ||
      invite.source === 'open-roster-application'
    ) {
      return res.status(403).json({ error: 'Use the verified registration invitation flow.' });
    }
    if (invite.status !== 'Pending') return res.status(400).json({ error: 'Invite already processed' });
    if (invite.invitedEmail?.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Only the invited player can accept or decline this invitation.' });
    }

    const { decision } = req.body as { decision: 'Accepted' | 'Declined' };
    if (decision !== 'Accepted' && decision !== 'Declined') {
      return res.status(400).json({ error: 'Choose whether to accept or decline the invitation.' });
    }
    if (decision === 'Declined') {
      invite.status = 'Declined';
      saveDatabase(db);
      return res.json(db);
    }

    const team = db.teams.find((t) => t.id === invite.teamId);
    const league = db.leagues.find((l) => l.id === invite.leagueId);
    if (!team || !league) return res.status(404).json({ error: 'Team or league not found' });

    const rosterPlayers = db.players.filter((player) => player.teamId === team.id);
    const rosterWithReservations = teamRosterWithReservations(team.id, invite.id);
    const evalRes = evaluateTeamRosterAddition(team, league, rosterWithReservations, invite.invitedGender);
    if (!evalRes.allowed) {
      return res.status(400).json({ error: evalRes.reason });
    }
    if (evalRes.shouldAutoFlipTo4M7F) {
      team.customMaleCap = 4;
      team.customFemaleCap = 7;
      team.autoFlippedCoEd = true;
    }

    const nowIso = new Date().toISOString();
    if (invite.invitedPlayerId) {
      const fa = db.players.find((p) => p.id === invite.invitedPlayerId);
      if (fa) {
        const previousTeam = db.teams.find((entry) => entry.id === fa.teamId);
        if (previousTeam && previousTeam.id !== team.id) {
          markTeamRosterChanged(previousTeam, nowIso);
        }
        fa.teamId = team.id;
        fa.leagueId = league.id;
        fa.isFreeAgent = false;
        fa.joinedTeamAt = nowIso;
      }
    } else {
      db.players.push({
        id: uid('pl'),
        name: invite.invitedName,
        email: invite.invitedEmail || `${invite.invitedName.toLowerCase().replace(/[^a-z]/g, '')}@pitchpot.io`,
        teamId: team.id,
        leagueId: league.id,
        position: invite.position,
        gender: invite.invitedGender,
        jerseyNumber: rosterPlayers.length + 4,
        skillRating: league.skillLevel,
        isCaptain: false,
        gamesPlayed: 0,
        goals: 0,
        assists: 0,
        cleanSheets: 0,
        wins: 0,
        yellowCards: 0,
        redCards: 0,
        suspendedNextMatch: false,
        motmAwards: 0,
        joinedTeamAt: nowIso,
        lastMarketActionAt: nowIso,
        marketListing: null,
        loansUsedThisSeason: 0,
        activeLoanId: null,
        waiverSigned: true,
        waiverSignedAt: nowIso,
        waiverSignatureName: invite.invitedName,
      });
    }
    markTeamRosterChanged(team, nowIso);

    invite.status = 'Accepted';
    db.doneDeals.unshift({
      id: uid('dd'),
      leagueId: league.id,
      kind: 'free_agent',
      summary: `${invite.invitedName} accepted invite to ${team.name}`,
      details: `${invite.isPaidInFullFreeJoin ? '$0 Free Join (Team Paid in Full)' : 'Split-Pay Teammate Spot'} · ${invite.invitedGender}`,
      timestamp: nowIso,
    });
    saveDatabase(db);
    res.json(db);
  });

  // Payment reminders & recording
  app.post('/api/teams/:id/remind', (req, res) => {
    const team = db.teams.find((t) => t.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found' });
    team.lastReminderAt = new Date().toISOString();
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/teams/:id/record-payment', (req, res) => {
    const team = db.teams.find((t) => t.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found' });
    if (team.stripeCustomerId || team.registrationPaymentsRequireStripe) {
      return res.status(403).json({ error: 'Stripe-managed team balances can only be updated by verified payment events.' });
    }
    const { amount } = req.body as { amount?: number };
    team.amountPaid = amount !== undefined ? Math.min(team.totalFee, team.amountPaid + Number(amount)) : team.totalFee;
    const nowIso = new Date().toISOString();
    if (team.amountPaid >= team.totalFee) {
      team.paymentMode = 'full';
      team.registrationStatus = 'Complete';
      team.registrationCompletedAt = team.registrationCompletedAt || nowIso;
      db.players.forEach((p) => {
        if (p.teamId === team.id && p.waiverSigned && p.registrationStatus !== 'Complete') {
          p.registrationStatus = 'Complete';
          p.registrationCompletedAt = nowIso;
        }
      });
    } else {
      team.registrationStatus = 'Pending Payment';
    }
    const league = db.leagues.find((entry) => entry.id === team.leagueId);
    if (league) setTeamConfirmation(team, league);
    saveDatabase(db);
    res.json(db);
  });

  // Staff Manager
  app.post('/api/staff', (req, res) => {
    const { name, email, role, permissions } = req.body as Partial<StaffMember>;
    if (!name || !email || !role) return res.status(400).json({ error: 'Name, email, and role required' });
    db.staff.push({
      id: uid('st'),
      name,
      email,
      role,
      permissions: permissions && permissions.length > 0 ? permissions : ['League Ops'],
      inviteCode: role.slice(0, 3).toUpperCase() + Math.floor(100 + Math.random() * 899),
      status: 'Invited',
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.delete('/api/staff/:id', (req, res) => {
    db.staff = db.staff.filter((s) => s.id !== req.params.id);
    saveDatabase(db);
    res.json(db);
  });

  // Partners & Sponsors + Become a Partner Form
  app.post('/api/partners', (req, res) => {
    const { name, category, tagline, promoUrl, contactEmail, status } = req.body as Partial<Partner>;
    if (!name || !tagline) return res.status(400).json({ error: 'Partner name and description required' });
    db.partners.push({
      id: uid('pt'),
      name,
      category: category || 'Local Sponsor',
      tagline,
      promoUrl: promoUrl || 'https://example.com',
      contactEmail,
      status: status || 'Approved',
    });
    saveDatabase(db);
    res.json(db);
  });

  app.patch('/api/partners/:id', (req, res) => {
    const partner = db.partners.find((p) => p.id === req.params.id);
    if (!partner) return res.status(404).json({ error: 'Partner not found' });
    Object.assign(partner, req.body);
    saveDatabase(db);
    res.json(db);
  });

  app.delete('/api/partners/:id', (req, res) => {
    db.partners = db.partners.filter((p) => p.id !== req.params.id);
    saveDatabase(db);
    res.json(db);
  });

  // Promo Codes
  app.post('/api/promos', requireSuperAdminSession, async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    const rawCode = req.body?.code;
    const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
    const discountPercent =
      req.body?.discountPercent === undefined ? undefined : Number(req.body.discountPercent);
    const discountAmount =
      discountPercent === undefined ? Number(req.body?.discountAmount) : undefined;
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (!code || code.length > 64) {
      return res.status(400).json({ error: 'Enter a promo code up to 64 characters long.' });
    }
    if (
      discountPercent !== undefined
        ? !Number.isFinite(discountPercent) || discountPercent <= 0 || discountPercent > 100
        : !Number.isFinite(discountAmount) || discountAmount! <= 0
    ) {
      return res.status(400).json({ error: 'Enter a discount percentage from 1 to 100.' });
    }
    if (db.promoCodes.some((promo) => promo.code.toUpperCase() === code)) {
      return res.status(409).json({ error: 'That promo code already exists.' });
    }

    const promo: PromoCode = {
      id: uid('pr'),
      code,
      ...(discountPercent !== undefined ? { discountPercent } : { discountAmount }),
      description:
        description ||
        (discountPercent !== undefined ? `${discountPercent}% off entry` : `$${discountAmount} off entry`),
      active: true,
      uses: 0,
    };
    db.promoCodes.push(promo);
    saveDatabase(db);
    res.json(db);
  });

  app.patch('/api/promos/:id', requireSuperAdminSession, async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    const pr = db.promoCodes.find((p) => p.id === req.params.id);
    if (!pr) return res.status(404).json({ error: 'Promo not found' });
    if (typeof req.body?.active !== 'boolean') {
      return res.status(400).json({ error: 'Choose whether the promo code is active or paused.' });
    }
    pr.active = req.body.active;
    saveDatabase(db);
    res.json(db);
  });

  app.delete('/api/promos/:id', requireSuperAdminSession, async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    const promoIndex = db.promoCodes.findIndex((promo) => promo.id === req.params.id);
    if (promoIndex === -1) return res.status(404).json({ error: 'Promo not found' });
    db.promoCodes.splice(promoIndex, 1);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/admin/payment-links', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (identity.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access is required.' });
    }

    const amount = Number(req.body?.amount);
    const amountCents = Math.round(amount * 100);
    const recipientEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (!Number.isFinite(amount) || amountCents < 1 || amountCents > 99999999) {
      return res.status(400).json({ error: 'Enter an amount between $0.01 and $999,999.99.' });
    }
    if (recipientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return res.status(400).json({ error: 'Enter a valid recipient email address.' });
    }
    if (description.length > 120) {
      return res.status(400).json({ error: 'Payment description must be 120 characters or fewer.' });
    }
    if (recipientEmail && !isSmtpConfigured()) {
      return res.status(503).json({
        error: 'Email delivery is not configured. Leave the email blank to create a shareable link.',
      });
    }
    const paymentClient = requireStripe(res);
    if (!paymentClient) return;
    const currency = (process.env.STRIPE_CURRENCY || 'cad').toLowerCase();
    try {
      const session = await paymentClient.checkout.sessions.create({
        mode: 'payment',
        customer_email: recipientEmail || undefined,
        allowed_payment_method_types: ['card'],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency,
              unit_amount: amountCents,
              product_data: { name: description || 'Ball Out Soccer payment' },
            },
          },
        ],
        payment_intent_data: {
          metadata: {
            purpose: 'admin_custom_payment',
            adminUserId: identity.userId,
            description: description || 'Ball Out Soccer payment',
          },
        },
        metadata: {
          purpose: 'admin_custom_payment',
          adminUserId: identity.userId,
          description: description || 'Ball Out Soccer payment',
        },
        success_url: `${appBaseUrl()}/?customPayment=success`,
        cancel_url: `${appBaseUrl()}/?customPayment=cancelled`,
      });
      if (!session.url) throw new Error('Stripe did not return a payment URL.');

      if (recipientEmail) {
        try {
          await sendAppEmail({
            to: recipientEmail,
            subject: 'Ball Out Soccer payment link',
            html: `<p>You have a payment request from Ball Out Soccer.</p><p><strong>${escapeHtml(description || 'Payment')}</strong> — $${(amountCents / 100).toFixed(2)} ${escapeHtml(currency.toUpperCase())}</p><p><a href="${session.url}">Pay securely with Stripe</a></p>`,
          });
        } catch (error) {
          console.error('Payment link was created but email delivery failed.', error);
          return res.status(502).json({
            error: 'The payment link was created, but email delivery failed. Copy and share the link instead.',
            checkoutUrl: session.url,
            emailSent: false,
          });
        }
      }

      return res.json({ checkoutUrl: session.url, emailSent: Boolean(recipientEmail) });
    } catch (error) {
      console.error('Unable to create admin payment link.', error);
      return res.status(502).json({ error: 'Could not create the Stripe payment link. Please try again.' });
    }
  });

  // Suspension Manager
  app.post('/api/players/:id/clear-suspension', (req, res) => {
    const p = db.players.find((pl) => pl.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'Player not found' });
    p.suspendedNextMatch = false;
    saveDatabase(db);
    res.json(db);
  });

  // Market Self-Listing
  app.post('/api/players/:id/market-listing', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const player = db.players.find(
      (entry) =>
        entry.id === req.params.id &&
        entry.email.trim().toLowerCase() === identity.email
    );
    if (!player) return res.status(403).json({ error: 'You can only manage your own transfer listing.' });

    const { action, mode, preferredPosition, availabilityNotes } = req.body as {
      action: 'list' | 'unlist';
      mode?: 'Swap Transfer' | '4-Game Loan' | 'Both';
      preferredPosition?: Player['position'];
      availabilityNotes?: string;
    };
    if (action !== 'list' && action !== 'unlist') {
      return res.status(400).json({ error: 'Choose whether to list or unlist your player profile.' });
    }

    if (action === 'unlist') {
      player.marketListing = null;
      player.lastMarketActionAt = new Date().toISOString();
      saveDatabase(db);
      return res.json(db);
    }

    if (player.activeLoanId) {
      return res.status(400).json({ error: 'Cannot list yourself while on an active 4-game loan' });
    }

    const refMs = new Date(player.lastMarketActionAt || player.joinedTeamAt).getTime();
    if (Date.now() - refMs < MARKET_COOLDOWN_MS) {
      return res.status(400).json({
        error: '3-day market cooldown has not elapsed yet since joining or last market action.',
      });
    }

    const listingMode =
      mode === undefined
        ? 'Both'
        : (['Swap Transfer', '4-Game Loan', 'Both'] as const).find(
            (candidate) => candidate === mode
          );
    if (!listingMode) return res.status(400).json({ error: 'Choose a valid transfer listing type.' });
    const listingPosition = (['GK', 'DEF', 'MID', 'FWD'] as Player['position'][]).find(
      (position) => position === preferredPosition
    );
    player.marketListing = {
      mode: listingMode,
      preferredPosition: listingPosition || player.position,
      availabilityNotes:
        typeof availabilityNotes === 'string' && availabilityNotes.trim()
          ? availabilityNotes.trim().slice(0, 300)
          : 'Available for league fixtures.',
      listedAt: new Date().toISOString(),
    };
    saveDatabase(db);
    res.json(db);
  });

  // 1-for-1 Swap Transfer
  app.post('/api/transfers/swap', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const {
      leagueId,
      initiatedByPlayerId,
      fromTeamId,
      toTeamId,
      offeredPlayerId,
      requestedPlayerId,
      note,
    } = req.body as {
      leagueId: string;
      initiatedByPlayerId: string;
      fromTeamId: string;
      toTeamId: string;
      offeredPlayerId: string;
      requestedPlayerId: string;
      note?: string;
    };

    const league = db.leagues.find((l) => l.id === leagueId);
    if (!league) return res.status(404).json({ error: 'League not found' });
    if (league.rosterLocked || league.isPlayoffsActive) {
      return res.status(400).json({ error: 'Rosters are locked for playoffs.' });
    }
    const rankForDeadline = computeServerStandings(league.id, db).find((row) => row.teamId === fromTeamId)?.rank ?? 99;
    const extensionWeeks =
      rankForDeadline >= 8 && rankForDeadline <= 10 ? Math.max(0, league.transferExtensionWeeks ?? 1) : 0;
    const openWeek = league.transferWindowOpenWeek ?? 1;
    if (league.currentWeek < openWeek) {
      return res.status(400).json({ error: `Transfer window opens in Week ${openWeek}.` });
    }
    const effectiveDeadline = league.transferDeadlineWeek + extensionWeeks;
    if (league.currentWeek > effectiveDeadline) {
      return res.status(400).json({
        error: `Your team can no longer initiate transfers after Week ${effectiveDeadline}${extensionWeeks ? ` (including the ${extensionWeeks}-week lower-table extension)` : ''}. Pending offers can still be accepted or declined.`,
      });
    }
    if (fromTeamId === toTeamId) {
      return res.status(400).json({ error: 'Swap must be between two different teams.' });
    }

    const initiator = db.players.find((p) => p.id === initiatedByPlayerId);
    const fromTeam = db.teams.find((t) => t.id === fromTeamId);
    const toTeam = db.teams.find((t) => t.id === toTeamId);
    const offeredPlayer = db.players.find((p) => p.id === offeredPlayerId && p.teamId === fromTeamId);
    const requestedPlayer = db.players.find((p) => p.id === requestedPlayerId && p.teamId === toTeamId);

    if (
      !initiator ||
      initiator.email.trim().toLowerCase() !== identity.email ||
      initiator.teamId !== fromTeamId ||
      !fromTeam ||
      !toTeam ||
      !offeredPlayer ||
      !requestedPlayer
    ) {
      return res.status(400).json({ error: 'Both teams and both swapped players must be valid (1-for-1 Swap required).' });
    }
    if (initiator.id !== offeredPlayer.id) {
      return res.status(403).json({ error: 'A player can only propose a swap for themselves.' });
    }
    if (offeredPlayer.activeLoanId || requestedPlayer.activeLoanId) {
      return res.status(400).json({ error: 'Players currently on an active loan cannot be permanently swapped.' });
    }

    const standings = computeServerStandings(leagueId, db);
    const fromRank = standings.find((s) => s.teamId === fromTeamId)?.rank ?? 99;
    const isStrugglingLifeline = fromRank >= 8 && fromRank <= 10;

    if (!initiator.isCaptain) {
      if (!isStrugglingLifeline) {
        return res.status(403).json({
          error: 'Only the Team Captain can initiate swaps unless the team is ranked 8th, 9th, or 10th (Struggling Team Lifeline).',
        });
      }
      if (fromTeam.lastLifelineRequestAt) {
        const elapsed = Date.now() - new Date(fromTeam.lastLifelineRequestAt).getTime();
        if (elapsed < LIFELINE_COOLDOWN_MS) {
          return res.status(400).json({
            error: 'Struggling Team Lifeline is on a 3-day cooldown since the last request.',
          });
        }
      }
      fromTeam.lastLifelineRequestAt = new Date().toISOString();
    }

    db.transfers.unshift({
      id: uid('tr'),
      kind: 'swap',
      leagueId,
      status: 'Pending',
      createdAt: new Date().toISOString(),
      initiatedByPlayerId,
      initiatedByName: initiator.name,
      isStrugglingTeamLifeline: isStrugglingLifeline,
      note: note || (isStrugglingLifeline ? `Rank #${fromRank} Struggling Team Lifeline 1-for-1 Swap` : '1-for-1 Swap Transfer'),
      fromTeamId,
      toTeamId,
      offeredPlayerId,
      requestedPlayerId,
      swapApprovals: {
        requestingCaptain: initiator.isCaptain,
        targetCaptain: false,
        offeredPlayer: initiator.id === offeredPlayerId,
        requestedPlayer: false,
        admin: !league.requireAdminTransferSignOff,
      },
    });
    saveDatabase(db);
    res.json(db);
  });

  // 4-Game Loan
  app.post('/api/transfers/loan', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const {
      leagueId,
      initiatedByPlayerId,
      borrowingTeamId,
      lendingTeamId,
      loanMode,
      loanPlayerIds,
      note,
    } = req.body as {
      leagueId: string;
      initiatedByPlayerId: string;
      borrowingTeamId: string;
      lendingTeamId: string;
      loanMode: 'single' | 'rotating';
      loanPlayerIds: string[];
      note?: string;
    };

    const league = db.leagues.find((l) => l.id === leagueId);
    if (!league) return res.status(404).json({ error: 'League not found' });
    if (league.rosterLocked || league.isPlayoffsActive) {
      return res.status(400).json({ error: 'Loans are blocked during playoffs and roster lock.' });
    }
    const borrowingRank = computeServerStandings(league.id, db).find(
      (row) => row.teamId === borrowingTeamId
    )?.rank ?? 99;
    const extensionWeeks =
      borrowingRank >= 8 && borrowingRank <= 10 ? Math.max(0, league.transferExtensionWeeks ?? 1) : 0;
    const openWeek = league.transferWindowOpenWeek ?? 1;
    if (league.currentWeek < openWeek) {
      return res.status(400).json({ error: `Transfer window opens in Week ${openWeek}.` });
    }
    const effectiveDeadline = league.transferDeadlineWeek + extensionWeeks;
    if (league.currentWeek > effectiveDeadline) {
      return res.status(400).json({
        error: `Your team can no longer initiate transfers after Week ${effectiveDeadline}${extensionWeeks ? ` (including the ${extensionWeeks}-week lower-table extension)` : ''}. Pending offers can still be accepted or declined.`,
      });
    }
    if (borrowingTeamId === lendingTeamId) {
      return res.status(400).json({ error: 'Borrowing and lending teams must be different.' });
    }
    if (!loanPlayerIds || loanPlayerIds.length === 0) {
      return res.status(400).json({ error: 'Select at least 1 player for the 4-game loan.' });
    }
    if (loanMode === 'single' && loanPlayerIds.length !== 1) {
      return res.status(400).json({ error: 'Single Player Mode requires exactly 1 player.' });
    }
    if (loanMode === 'rotating' && loanPlayerIds.length > 4) {
      return res.status(400).json({ error: 'Multi-Player Rotating Mode supports up to 4 players.' });
    }

    const initiator = db.players.find((p) => p.id === initiatedByPlayerId);
    const borrowingTeam = db.teams.find((t) => t.id === borrowingTeamId);
    const lendingTeam = db.teams.find((t) => t.id === lendingTeamId);
    if (!initiator || !borrowingTeam || !lendingTeam) {
      return res.status(400).json({ error: 'Invalid team or initiator.' });
    }
    if (initiator.email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'You can only propose a loan as yourself.' });
    }
    if (initiator.teamId !== borrowingTeamId) {
      return res.status(403).json({ error: 'Only a member of the borrowing team can initiate this loan.' });
    }

    const standings = computeServerStandings(leagueId, db);
    const borrowRank = standings.find((s) => s.teamId === borrowingTeamId)?.rank ?? 99;
    const lendRank = standings.find((s) => s.teamId === lendingTeamId)?.rank ?? 1;
    if (borrowRank < lendRank) {
      return res.status(400).json({
        error: `Anti-stacking rule: Higher-ranked #${borrowRank} ${borrowingTeam.name} cannot borrow from lower-ranked #${lendRank} ${lendingTeam.name}.`,
      });
    }

    const borrowRosterCount = db.players.filter((p) => p.teamId === borrowingTeamId).length;
    if (borrowRosterCount >= borrowingTeam.rosterLimit) {
      return res.status(400).json({ error: 'Borrowing team has no open roster spots.' });
    }

    for (const pid of loanPlayerIds) {
      const p = db.players.find((pl) => pl.id === pid && pl.teamId === lendingTeamId);
      if (!p) return res.status(400).json({ error: 'All loan players must belong to the lending team.' });
      if (p.loansUsedThisSeason >= 1) {
        return res.status(400).json({ error: `${p.name} has already used their 1 loan per season limit.` });
      }
      if (p.activeLoanId) {
        return res.status(400).json({ error: `${p.name} is already locked in an active loan.` });
      }
    }

    const isStrugglingLifeline = borrowRank >= 8 && borrowRank <= 10;
    if (!initiator.isCaptain) {
      if (!isStrugglingLifeline) {
        return res.status(403).json({
          error: 'Only Captains can propose loans unless your team is in 8th, 9th, or 10th place (Struggling Team Lifeline).',
        });
      }
      if (borrowingTeam.lastLifelineRequestAt) {
        const elapsed = Date.now() - new Date(borrowingTeam.lastLifelineRequestAt).getTime();
        if (elapsed < LIFELINE_COOLDOWN_MS) {
          return res.status(400).json({ error: 'Struggling Team Lifeline is on a 3-day cooldown.' });
        }
      }
      borrowingTeam.lastLifelineRequestAt = new Date().toISOString();
    }

    const playersAccepted: Record<string, boolean> = {};
    for (const pid of loanPlayerIds) {
      playersAccepted[pid] = pid === initiatedByPlayerId;
    }

    db.transfers.unshift({
      id: uid('ln'),
      kind: 'loan',
      leagueId,
      status: 'Pending',
      createdAt: new Date().toISOString(),
      initiatedByPlayerId,
      initiatedByName: initiator.name,
      isStrugglingTeamLifeline: isStrugglingLifeline,
      note:
        note ||
        `${loanMode === 'rotating' ? 'Multi-Player Rotating' : 'Single Player'} 4-Game Loan`,
      borrowingTeamId,
      lendingTeamId,
      loanMode,
      loanPlayerIds,
      gamesTotal: 4,
      gamesRemaining: 4,
      gameLogs: [],
      loanApprovals: {
        borrowingCaptain: initiator.isCaptain && initiator.teamId === borrowingTeamId,
        lendingCaptain: initiator.isCaptain && initiator.teamId === lendingTeamId,
        playersAccepted,
        admin: !league.requireAdminTransferSignOff,
      },
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/transfers/:id/approve', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const tr = db.transfers.find((t) => t.id === req.params.id);
    if (!tr) return res.status(404).json({ error: 'Request not found' });
    if (tr.status !== 'Pending') return res.status(400).json({ error: 'Request is no longer pending' });

    const league = db.leagues.find((l) => l.id === tr.leagueId);
    const { role, playerId } = req.body as { role: string; playerId?: string };
    const actor = db.players.find(
      (player) =>
        player.leagueId === tr.leagueId &&
        player.email.trim().toLowerCase() === identity.email
    );
    const isAdmin = identity.role === 'admin';
    const allowed =
      role === 'admin'
        ? isAdmin
        : tr.kind === 'swap'
          ? Boolean(
              actor &&
                ((role === 'requestingCaptain' && actor.teamId === tr.fromTeamId && actor.isCaptain) ||
                  (role === 'targetCaptain' && actor.teamId === tr.toTeamId && actor.isCaptain) ||
                  (role === 'offeredPlayer' && actor.id === tr.offeredPlayerId) ||
                  (role === 'requestedPlayer' && actor.id === tr.requestedPlayerId))
            )
          : Boolean(
              actor &&
                ((role === 'borrowingCaptain' && actor.teamId === tr.borrowingTeamId && actor.isCaptain) ||
                  (role === 'lendingCaptain' && actor.teamId === tr.lendingTeamId && actor.isCaptain) ||
                  (role === 'player' && playerId === actor.id && tr.loanPlayerIds?.includes(actor.id)))
            );
    if (!allowed) {
      return res.status(403).json({ error: 'Only the verified player, team captain, or league admin for this approval can approve it.' });
    }

    if (tr.kind === 'swap' && tr.swapApprovals) {
      if (role === 'requestingCaptain') tr.swapApprovals.requestingCaptain = true;
      if (role === 'targetCaptain') tr.swapApprovals.targetCaptain = true;
      if (role === 'offeredPlayer') tr.swapApprovals.offeredPlayer = true;
      if (role === 'requestedPlayer') tr.swapApprovals.requestedPlayer = true;
      if (role === 'admin') tr.swapApprovals.admin = true;

      const appv = tr.swapApprovals;
      const adminOk = !league?.requireAdminTransferSignOff || appv.admin;
      if (
        appv.requestingCaptain &&
        appv.targetCaptain &&
        appv.offeredPlayer &&
        appv.requestedPlayer &&
        adminOk
      ) {
        const pOut = db.players.find((p) => p.id === tr.offeredPlayerId);
        const pIn = db.players.find((p) => p.id === tr.requestedPlayerId);
        const tFrom = db.teams.find((t) => t.id === tr.fromTeamId);
        const tTo = db.teams.find((t) => t.id === tr.toTeamId);
        if (pOut && pIn && tFrom && tTo) {
          pOut.teamId = tTo.id;
          pIn.teamId = tFrom.id;
          pOut.isCaptain = false;
          pIn.isCaptain = false;
          const nowIso = new Date().toISOString();
          pOut.joinedTeamAt = nowIso;
          pIn.joinedTeamAt = nowIso;
          markTeamRosterChanged(tFrom, nowIso);
          markTeamRosterChanged(tTo, nowIso);
          pOut.marketListing = null;
          pIn.marketListing = null;
          pOut.lastMarketActionAt = nowIso;
          pIn.lastMarketActionAt = nowIso;
          tr.status = 'Completed';
          tr.completedAt = nowIso;
          db.doneDeals.unshift({
            id: uid('dd'),
            leagueId: tr.leagueId,
            kind: 'swap',
            summary: `1-for-1 Swap: ${pOut.name} (${tFrom.name}) <-> ${pIn.name} (${tTo.name})`,
            details: 'All 4 approvals verified · Rosters updated automatically',
            timestamp: nowIso,
          });
        }
      }
    } else if (tr.kind === 'loan' && tr.loanApprovals) {
      if (role === 'borrowingCaptain') tr.loanApprovals.borrowingCaptain = true;
      if (role === 'lendingCaptain') tr.loanApprovals.lendingCaptain = true;
      if (role === 'admin') tr.loanApprovals.admin = true;
      if (role === 'player' && playerId && tr.loanPlayerIds?.includes(playerId)) {
        tr.loanApprovals.playersAccepted[playerId] = true;
      }

      const appv = tr.loanApprovals;
      const allPlayersOk = (tr.loanPlayerIds || []).every((pid) => appv.playersAccepted[pid]);
      const adminOk = !league?.requireAdminTransferSignOff || appv.admin;
      if (appv.borrowingCaptain && appv.lendingCaptain && allPlayersOk && adminOk) {
        tr.status = 'Active';
        const nowIso = new Date().toISOString();
        const borrowTeam = db.teams.find((t) => t.id === tr.borrowingTeamId);
        const lendTeam = db.teams.find((t) => t.id === tr.lendingTeamId);
        const pNames: string[] = [];
        for (const pid of tr.loanPlayerIds || []) {
          const pl = db.players.find((p) => p.id === pid);
          if (pl) {
            pl.activeLoanId = tr.id;
            pl.loansUsedThisSeason += 1;
            pl.marketListing = null;
            pl.lastMarketActionAt = nowIso;
            pNames.push(pl.name);
          }
        }
        db.doneDeals.unshift({
          id: uid('dd'),
          leagueId: tr.leagueId,
          kind: 'loan',
          summary: `4-Game Loan (${tr.loanMode === 'rotating' ? 'Rotating' : 'Single'}): ${pNames.join(', ')} (${lendTeam?.name} -> ${borrowTeam?.name})`,
          details: '4 of 4 games remaining · Ineligible for original club during 4-game window',
          timestamp: nowIso,
        });
      }
    }

    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/transfers/:id/reject', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const tr = db.transfers.find((t) => t.id === req.params.id);
    if (!tr) return res.status(404).json({ error: 'Request not found' });
    const actor = db.players.find(
      (player) =>
        player.leagueId === tr.leagueId &&
        player.email.trim().toLowerCase() === identity.email
    );
    const involvedTeamIds =
      tr.kind === 'swap'
        ? [tr.fromTeamId, tr.toTeamId]
        : [tr.borrowingTeamId, tr.lendingTeamId];
    const involvedPlayerIds =
      tr.kind === 'swap'
        ? [tr.offeredPlayerId, tr.requestedPlayerId]
        : tr.loanPlayerIds || [];
    const isInvolved = Boolean(
      actor &&
        (actor.id === tr.initiatedByPlayerId ||
          involvedPlayerIds.includes(actor.id) ||
          (actor.isCaptain && involvedTeamIds.includes(actor.teamId)))
    );
    if (identity.role !== 'admin' && !isInvolved) {
      return res.status(403).json({ error: 'Only a participant, team captain, or league admin can reject this request.' });
    }
    if (tr.status !== 'Pending') return res.status(400).json({ error: 'Request is no longer pending' });
    tr.status = 'Rejected';
    saveDatabase(db);
    res.json(db);
  });

  app.get('/api/subs/:id/matchday-pass', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const sub = db.subRequests.find((entry) => entry.id === req.params.id);
    if (!sub || sub.visibility !== 'open-network') {
      return res.status(404).json({ error: 'Matchday pass not found.' });
    }
    const accountHash = hashAuthValue(identity.userId);
    const approvedApplication = (sub.applications || []).some(
      (application) =>
        application.accountHash === accountHash && application.status === 'Accepted'
    );
    if (
      !approvedApplication ||
      (sub.status !== 'Claimed' && sub.status !== 'Filled') ||
      sub.claimedByAccountHash !== accountHash
    ) {
      return res.status(403).json({ error: 'The captain must approve your sub request before match details are available.' });
    }
    const league = db.leagues.find((entry) => entry.id === sub.leagueId);
    const match = db.matches.find((entry) => entry.id === sub.matchId);
    const team = db.teams.find((entry) => entry.id === sub.teamId);
    if (
      !league ||
      !match ||
      !team ||
      match.status !== 'Scheduled' ||
      match.scheduleAlertStatus === 'Cancelled'
    ) {
      return res.status(410).json({ error: 'This matchday pass is no longer active.' });
    }
    const opponentTeamId = match.homeTeamId === team.id ? match.awayTeamId : match.homeTeamId;
    const opponent = db.teams.find((entry) => entry.id === opponentTeamId);
    const venue = db.venues.find((entry) => entry.id === league.venueId);
    res.json({
      pass: {
        matchId: match.id,
        leagueName: league.name,
        scheduledDate: match.scheduledDate,
        scheduledTime: match.scheduledTime,
        fieldNumber: match.fieldNumber,
        venueName: venue?.name || league.locationName,
        venueAddress: venue?.address || '',
        mapsUrl: venue?.mapsUrl || '',
        teamName: team.name,
        kitColor: team.kitColor,
        opponentName: opponent?.name || (match.homeTeamId === team.id ? match.awayTeamName : match.homeTeamName),
        opponentKitColor: opponent?.kitColor || '',
        lobbyMessages: db.opponentMessages
          .filter((entry) => entry.matchId === match.id)
          .map(({ senderName, teamName, text, timestamp }) => ({
            senderName,
            teamName,
            text,
            timestamp,
          })),
      },
    });
  });

  // Emergency Sub Request Board
  app.post('/api/subs', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const {
      leagueId,
      matchId,
      teamId,
      requestedByPlayerId,
      positionNeeded,
      positionsNeeded,
      subVisibility,
      subFee,
    } = req.body as {
      leagueId: string;
      matchId: string;
      teamId: string;
      requestedByPlayerId?: string;
      positionNeeded?: SubRequest['positionNeeded'];
      positionsNeeded?: Player['position'][];
      subVisibility?: SubRequest['visibility'];
      subFee: string;
    };
    const league = db.leagues.find((l) => l.id === leagueId);
    const match = db.matches.find((m) => m.id === matchId);
    const team = db.teams.find((t) => t.id === teamId);
    const requester = db.players.find(
      (player) => player.id === requestedByPlayerId && player.teamId === teamId
    );
    if (
      !league ||
      !match ||
      !team ||
      team.leagueId !== leagueId ||
      match.leagueId !== leagueId ||
      match.status !== 'Scheduled' ||
      match.scheduleAlertStatus === 'Cancelled' ||
      (match.homeTeamId !== teamId && match.awayTeamId !== teamId) ||
      !requester
    ) {
      return res.status(400).json({ error: 'A team player must select one of their team’s upcoming matches.' });
    }
    if (requester.email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Sign in with the team player account that is posting this request.' });
    }
    if (!requester.isCaptain || team.captainId !== requester.id) {
      return res.status(403).json({ error: 'Only the team captain can post substitute requests.' });
    }
    if (requester.registrationStatus !== 'Complete') {
      return res.status(403).json({ error: 'Only players with completed registration can post sub requests.' });
    }
    if (
      (subVisibility !== undefined && subVisibility !== 'league-only' && subVisibility !== 'open-network') ||
      (subVisibility === 'open-network' && league.allowCrossLeagueSubs !== true)
    ) {
      return res.status(400).json({ error: 'Cross-league subs are disabled by this league host.' });
    }
    const isPlayoffMatch = league.isPlayoffsActive || (match.stage !== 'Regular' && match.stage !== 'Group');
    if (isPlayoffMatch && league.blockSubRequestsDuringPlayoffs !== false) {
      return res.status(400).json({
        error: 'Sub requests are blocked during playoffs by this league host.',
      });
    }
    const allowedPositions = new Set<Player['position']>(['GK', 'DEF', 'MID', 'FWD']);
    if (
      positionsNeeded !== undefined &&
      (!Array.isArray(positionsNeeded) || positionsNeeded.length === 0)
    ) {
      return res.status(400).json({ error: 'Choose at least one substitute position.' });
    }
    const requestedPositions =
      Array.isArray(positionsNeeded) && positionsNeeded.length
        ? positionsNeeded
        : positionNeeded && positionNeeded !== 'ANY'
          ? [positionNeeded]
          : ['ANY' as const];
    if (
      requestedPositions.length > 10 ||
      requestedPositions.some((position) => position !== 'ANY' && !allowedPositions.has(position))
    ) {
      return res.status(400).json({ error: 'Choose between 1 and 10 valid positions for the requested substitutes.' });
    }
    const validSubFees = new Set([
      'Free to Sub',
      '$10 Drop-In Sub Fee',
      'Free / Covered by Team',
    ]);
    if (subFee !== undefined && (typeof subFee !== 'string' || !validSubFees.has(subFee))) {
      return res.status(400).json({ error: 'Choose Free to Sub or the $10 Drop-In Sub Fee.' });
    }
    const normalizedSubFee = subFee || 'Free to Sub';
    const venue = db.venues.find((v) => v.id === league.venueId);
    const createdAt = new Date().toISOString();
    const requests: SubRequest[] = requestedPositions.map((position) => ({
      id: uid('sub'),
      leagueId,
      matchId,
      teamId,
      teamName: team.name,
      matchDate: match.scheduledDate,
      matchTime: match.scheduledTime,
      fieldLocation: [venue?.name || league.locationName, venue?.address, match.fieldNumber]
        .filter(Boolean)
        .join(' · '),
      city: league.city,
      venue: venue?.name || league.locationName,
      division: league.division,
      positionNeeded: position,
      visibility: subVisibility || 'league-only',
      skillLevel: league.skillLevel,
      subFee: normalizedSubFee,
      status: 'Open',
      applications: [],
      createdAt,
    }));
    db.subRequests.unshift(...requests);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/subs/:id/claim', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const sub = db.subRequests.find((s) => s.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Sub request not found' });
    const { playerId, guestName, guestPosition } = req.body as {
      playerId?: string;
      guestName?: string;
      guestPosition?: Player['position'];
    };
    const player = playerId
      ? db.players.find((entry) => entry.id === playerId && entry.email.trim().toLowerCase() === identity.email)
      : db.players.find(
          (entry) =>
            entry.email.trim().toLowerCase() === identity.email &&
            entry.availableToSub === true &&
            !entry.registrationCancelledAt
        );
    if (playerId && !player) return res.status(404).json({ error: 'Player not found in this league.' });
    if (player && player.email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Sign in with the player account accepting this sub request.' });
    }
    if (sub.status !== 'Open') return res.status(409).json({ error: 'Sub request is no longer available.' });
    if (player && player.teamId === sub.teamId) {
      return res.status(400).json({ error: 'You are already on this team roster.' });
    }
    if (player?.suspendedNextMatch) {
      return res.status(400).json({ error: 'Suspended players cannot accept sub requests.' });
    }
    if (player && player.availableToSub !== true) {
      return res.status(400).json({ error: 'Turn on Available to Sub in your profile before accepting a request.' });
    }
    if (!player || player.leagueId !== sub.leagueId) {
      return res.status(403).json({
        error: 'Players outside this league must apply to an open-network request and wait for captain approval.',
      });
    }
    const claimantName = player?.name || (typeof guestName === 'string' ? guestName.trim() : '');
    const claimantPosition = player?.position || guestPosition;
    if (!claimantName || claimantName.length > 80 || !['GK', 'DEF', 'MID', 'FWD'].includes(String(claimantPosition))) {
      return res.status(400).json({ error: 'Enter your name and select a valid position to accept this request.' });
    }
    const league = db.leagues.find((entry) => entry.id === sub.leagueId);
    const match = db.matches.find((entry) => entry.id === sub.matchId);
    const team = db.teams.find((entry) => entry.id === sub.teamId && entry.leagueId === sub.leagueId);
    if (
      !league ||
      !match ||
      !team ||
      match.status !== 'Scheduled' ||
      match.scheduleAlertStatus === 'Cancelled' ||
      (match.homeTeamId !== sub.teamId && match.awayTeamId !== sub.teamId) ||
      ((league.isPlayoffsActive || (match.stage !== 'Regular' && match.stage !== 'Group')) &&
        league.blockSubRequestsDuringPlayoffs !== false)
    ) {
      return res.status(409).json({ error: 'This sub request is no longer valid for an upcoming match.' });
    }
    if (sub.positionNeeded !== 'ANY' && claimantPosition !== sub.positionNeeded) {
      return res.status(400).json({ error: `This request is for a ${sub.positionNeeded} player.` });
    }
    if (
      db.players.some(
        (entry) =>
          entry.email.trim().toLowerCase() === identity.email &&
          (entry.teamId === match.homeTeamId || entry.teamId === match.awayTeamId)
      )
    ) {
      return res.status(400).json({ error: 'A player already scheduled in this match cannot accept its sub request.' });
    }
    if (
      db.subRequests.some(
        (entry) =>
          entry.id !== sub.id &&
          entry.matchId === match.id &&
          (entry.status === 'Claimed' || entry.status === 'Filled') &&
          (entry.claimedByAccountHash === hashAuthValue(identity.userId) ||
            (player && entry.claimedByPlayerId === player.id))
      )
    ) {
      return res.status(409).json({ error: 'You have already accepted another sub request for this match.' });
    }

    sub.status = 'Claimed';
    sub.claimedByPlayerId = player?.leagueId === sub.leagueId ? player.id : undefined;
    sub.claimedByName = claimantName;
    sub.claimedByPosition = claimantPosition;
    sub.claimedByAccountHash = hashAuthValue(identity.userId);
    sub.applications = (sub.applications || []).map((application) => ({
      ...application,
      status:
        player && application.playerId === player.id
          ? 'Accepted'
          : application.status === 'Pending'
            ? 'Declined'
            : application.status,
    }));
    db.doneDeals.unshift({
      id: uid('dd'),
      leagueId: sub.leagueId,
      kind: 'sub',
      summary: `Sub Request Accepted: ${claimantName} -> ${sub.teamName}`,
      details: `${sub.matchDate} ${sub.matchTime} · ${sub.positionNeeded} · ${sub.subFee}`,
      timestamp: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/subs/:id/mark-filled', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const sub = db.subRequests.find((entry) => entry.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Sub request not found.' });
    if (sub.status === 'Filled' || sub.filledAt) {
      return res.status(409).json({ error: 'This sub request is already marked filled.' });
    }
    if (sub.status !== 'Claimed') {
      return res.status(409).json({ error: 'A substitute must accept the request before it can be marked filled.' });
    }
    const league = db.leagues.find((entry) => entry.id === sub.leagueId);
    const team = db.teams.find((entry) => entry.id === sub.teamId && entry.leagueId === sub.leagueId);
    const accountPlayerIds = new Set(
      db.players
        .filter(
          (player) =>
            player.email.trim().toLowerCase() === identity.email.trim().toLowerCase() ||
            player.onCallPartner?.partnerEmail.trim().toLowerCase() ===
              identity.email.trim().toLowerCase()
        )
        .map((player) => player.id)
    );
    const isCaptain = Boolean(
      team &&
        (team.captainAccountId === identity.userId || accountPlayerIds.has(team.captainId))
    );
    const isHost = league?.ownerUserId === identity.userId;
    if (!isCaptain && !isHost && identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only this team’s captain or league host can mark the request filled.' });
    }
    sub.filledAt = new Date().toISOString();
    sub.filledByUserId = identity.userId;
    sub.status = 'Filled';
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/subs/:id/apply', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const sub = db.subRequests.find((entry) => entry.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Sub request not found.' });
    if (sub.status !== 'Open') {
      return res.status(409).json({ error: 'This sub request is no longer accepting applications.' });
    }
    const { playerId } = req.body as { playerId: string };
    const player = db.players.find((entry) => entry.id === playerId);
    if (!player) return res.status(404).json({ error: 'Player not found.' });
    if (player.email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Sign in with the player account applying for this sub request.' });
    }
    const league = db.leagues.find((entry) => entry.id === sub.leagueId);
    const match = db.matches.find((entry) => entry.id === sub.matchId);
    const team = db.teams.find((entry) => entry.id === sub.teamId && entry.leagueId === sub.leagueId);
    const crossLeague = player.leagueId !== sub.leagueId;
    if (
      crossLeague &&
      (sub.visibility !== 'open-network' || league?.allowCrossLeagueSubs !== true)
    ) {
      return res.status(403).json({ error: 'This sub request is limited to players in its league.' });
    }
    if (player.teamId === sub.teamId) {
      return res.status(400).json({ error: 'Players on the requesting team cannot apply.' });
    }
    if (player.suspendedNextMatch || player.availableToSub !== true || player.registrationCancelledAt) {
      return res.status(400).json({ error: 'Enable Available to Sub and make sure your registration is active.' });
    }
    if (
      !league ||
      !match ||
      !team ||
      match.status !== 'Scheduled' ||
      match.scheduleAlertStatus === 'Cancelled' ||
      (match.homeTeamId !== sub.teamId && match.awayTeamId !== sub.teamId) ||
      ((league.isPlayoffsActive || (match.stage !== 'Regular' && match.stage !== 'Group')) &&
        league.blockSubRequestsDuringPlayoffs !== false)
    ) {
      return res.status(409).json({ error: 'This sub request is no longer valid for an upcoming match.' });
    }
    if (sub.positionNeeded !== 'ANY' && player.position !== sub.positionNeeded) {
      return res.status(400).json({ error: `This request is for a ${sub.positionNeeded} player.` });
    }
    if (
      db.players.some(
        (entry) =>
          entry.email.trim().toLowerCase() === identity.email &&
          (entry.teamId === match.homeTeamId || entry.teamId === match.awayTeamId)
      )
    ) {
      return res.status(400).json({ error: 'A player already scheduled in this match cannot apply for its sub request.' });
    }
    sub.applications = sub.applications || [];
    const accountHash = hashAuthValue(identity.userId);
    const existingApplication = sub.applications.find(
      (entry) => entry.playerId === player.id || entry.accountHash === accountHash
    );
    if (existingApplication) {
      return res.status(409).json({ error: 'You have already applied to this sub request.' });
    }
    sub.applications.push({
      playerId: player.id,
      playerName: player.name,
      status: 'Pending',
      accountHash,
      crossLeague,
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/subs/:id/respond', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const sub = db.subRequests.find((entry) => entry.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Sub request not found.' });
    const { captainPlayerId, applicantPlayerId, decision } = req.body as {
      captainPlayerId: string;
      applicantPlayerId: string;
      decision: 'accept' | 'decline';
    };
    const team = db.teams.find((entry) => entry.id === sub.teamId);
    const captain = db.players.find(
      (entry) => entry.id === captainPlayerId && entry.teamId === sub.teamId && entry.isCaptain
    );
    if (!team || !captain || team.captainId !== captain.id) {
      return res.status(403).json({ error: 'Only the requesting team captain can review applications.' });
    }
    if (captain.email.trim().toLowerCase() !== identity.email) {
      return res.status(403).json({ error: 'Sign in with the requesting team captain account to review applications.' });
    }
    if (decision !== 'accept' && decision !== 'decline') {
      return res.status(400).json({ error: 'Choose accept or decline.' });
    }
    if (sub.status !== 'Open') {
      return res.status(409).json({ error: 'This sub request has already been filled or closed.' });
    }
    const application = (sub.applications || []).find(
      (entry) => entry.playerId === applicantPlayerId && entry.status === 'Pending'
    );
    if (!application) return res.status(404).json({ error: 'Pending application not found.' });
    const applicant = db.players.find((entry) => entry.id === application.playerId);
    const league = db.leagues.find((entry) => entry.id === sub.leagueId);
    const match = db.matches.find((entry) => entry.id === sub.matchId);
    if (
      !applicant ||
      !league ||
      !match ||
      match.status !== 'Scheduled' ||
      match.scheduleAlertStatus === 'Cancelled' ||
      ((league.isPlayoffsActive || (match.stage !== 'Regular' && match.stage !== 'Group')) &&
        league.blockSubRequestsDuringPlayoffs !== false) ||
      applicant.teamId === sub.teamId ||
      applicant.suspendedNextMatch ||
      applicant.availableToSub !== true ||
      applicant.registrationCancelledAt ||
      (application.crossLeague &&
        (sub.visibility !== 'open-network' ||
          league.allowCrossLeagueSubs !== true ||
          !application.accountHash))
    ) {
      application.status = 'Declined';
      saveDatabase(db);
      return res.status(409).json({ error: 'This player is no longer eligible for the sub request.' });
    }
    if (decision === 'decline') {
      application.status = 'Declined';
      saveDatabase(db);
      return res.json(db);
    }

    if (
      db.players.some(
        (entry) =>
          entry.email.trim().toLowerCase() === applicant.email.trim().toLowerCase() &&
          (entry.teamId === match.homeTeamId || entry.teamId === match.awayTeamId)
      ) ||
      (sub.positionNeeded !== 'ANY' && applicant.position !== sub.positionNeeded) ||
      db.subRequests.some(
        (entry) =>
          entry.id !== sub.id &&
          entry.matchId === match.id &&
          (entry.status === 'Claimed' || entry.status === 'Filled') &&
          (entry.claimedByPlayerId === applicant.id ||
            (application.accountHash && entry.claimedByAccountHash === application.accountHash))
      )
    ) {
      application.status = 'Declined';
      saveDatabase(db);
      return res.status(409).json({ error: 'This player is no longer eligible for the selected match.' });
    }

    application.status = 'Accepted';
    sub.status = 'Claimed';
    sub.claimedByPlayerId = applicant.id;
    sub.claimedByName = applicant.name;
    sub.claimedByPosition = applicant.position;
    sub.claimedByAccountHash = application.accountHash;
    for (const otherApplication of sub.applications || []) {
      if (otherApplication.playerId !== applicant.id && otherApplication.status === 'Pending') {
        otherApplication.status = 'Declined';
      }
    }
    db.doneDeals.unshift({
      id: uid('dd'),
      leagueId: sub.leagueId,
      kind: 'sub',
      summary: `Sub Request Accepted: ${applicant.name} -> ${sub.teamName}`,
      details: `${sub.matchDate} ${sub.matchTime} · ${sub.positionNeeded} · ${sub.subFee}`,
      timestamp: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  // Ride Hub (Safe Public Carpool Matcher)
  app.post('/api/rides', (req, res) => {
    const {
      leagueId,
      riderPlayerId,
      landmarkType,
      landmarkName,
      riderPhone,
      matchDate,
      matchTime,
      detourEstimate,
    } = req.body as {
      leagueId: string;
      riderPlayerId: string;
      landmarkType: RideRequest['landmarkType'];
      landmarkName: string;
      riderPhone: string;
      matchDate: string;
      matchTime: string;
      detourEstimate?: string;
    };
    const player = db.players.find((p) => p.id === riderPlayerId);
    const team = db.teams.find((t) => t.id === player?.teamId);
    const league = db.leagues.find((l) => l.id === leagueId);
    const venue = db.venues.find((v) => v.id === league?.venueId);
    if (!player || !landmarkName) return res.status(400).json({ error: 'Public landmark required' });
    if (!riderPhone?.trim()) return res.status(400).json({ error: 'A contact number is required for pickup coordination.' });

    db.rides.unshift({
      id: uid('rd'),
      leagueId,
      venueName: venue?.name || league?.locationName || 'League Turf',
      matchDate: matchDate || 'Next Matchday',
      matchTime: matchTime || '7:00 PM',
      riderPlayerId: player.id,
      riderName: player.name,
      riderPhone: riderPhone.trim().slice(0, 40),
      riderTeamName: team?.name || 'Free Agent',
      landmarkType: landmarkType || 'Subway / GO Station',
      landmarkName,
      detourEstimate: detourEstimate || '~6 mins off route',
      status: 'Open',
      messages: [],
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/rides/:id/accept', (req, res) => {
    const ride = db.rides.find((r) => r.id === req.params.id);
    if (!ride) return res.status(404).json({ error: 'Ride request not found' });
    const { driverPlayerId, driverPhone, seatsAvailable, costOption } = req.body as {
      driverPlayerId: string;
      driverPhone: string;
      seatsAvailable: number;
      costOption: 'Free Lift' | 'Split Gas ($5)';
    };
    const driver = db.players.find((p) => p.id === driverPlayerId);
    if (!driver) return res.status(404).json({ error: 'Driver not found' });
    if (ride.status !== 'Open') return res.status(409).json({ error: 'This ride request has already been accepted.' });
    if (driver.id === ride.riderPlayerId) return res.status(400).json({ error: 'You cannot accept your own ride request.' });
    if (!driverPhone?.trim()) return res.status(400).json({ error: 'Enter a contact number so the rider can reach you.' });
    ride.status = 'Accepted';
    ride.driverPlayerId = driver.id;
    ride.driverName = driver.name;
    ride.driverPhone = driverPhone.trim().slice(0, 40);
    ride.seatsAvailable = Math.min(4, Math.max(1, Number(seatsAvailable) || 2));
    ride.costOption = costOption || 'Free Lift';
    driver.isTeamDriver = true;
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/rides/:id/status', (req, res) => {
    const ride = db.rides.find((r) => r.id === req.params.id);
    if (!ride) return res.status(404).json({ error: 'Ride request not found' });
    const { status } = req.body as { status: RideRequest['status'] };
    ride.status = status;
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/rides/:id/message', (req, res) => {
    const ride = db.rides.find((r) => r.id === req.params.id);
    if (!ride) return res.status(404).json({ error: 'Ride request not found' });
    const { senderName, text } = req.body as { senderName: string; text: string };
    if (!text?.trim()) return res.status(400).json({ error: 'Message text required' });
    ride.messages.push({
      id: uid('rc'),
      senderName: senderName || 'Player',
      text: text.trim(),
      timestamp: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  // Team Locker Room: Group Chat, 1-on-1 DMs, RSVP, Polls, MOTM
  app.post('/api/clubhouse/team-chat', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const { teamId, senderId, text } = req.body as {
      teamId: string;
      senderId: string;
      text: string;
    };
    const team = db.teams.find((entry) => entry.id === teamId);
    const sender = db.players.find(
      (entry) =>
        entry.id === senderId &&
        entry.teamId === team?.id &&
        entry.email.trim().toLowerCase() === identity.email
    );
    if (!team || !sender) {
      return res.status(403).json({ error: 'You can only send messages as yourself in your team.' });
    }
    if (!text?.trim()) return res.status(400).json({ error: 'Message required' });
    db.teamMessages.push({
      id: uid('tmsg'),
      teamId: team.id,
      senderId: sender.id,
      senderName: sender.name,
      text: text.trim(),
      timestamp: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/clubhouse/team-chat/:id/reply', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const { senderId, text } = req.body as {
      senderId?: string;
      text?: unknown;
    };
    const message = db.teamMessages.find((entry) => entry.id === req.params.id);
    if (!message) return res.status(404).json({ error: 'Team message not found.' });
    const sender = db.players.find(
      (entry) =>
        entry.id === senderId &&
        entry.teamId === message.teamId &&
        entry.email.trim().toLowerCase() === identity.email
    );
    if (!sender) {
      return res.status(403).json({ error: 'You can only reply as yourself in your team.' });
    }
    if (typeof text !== 'string' || !text.trim() || text.trim().length > 500) {
      return res.status(400).json({ error: 'Write a reply of 1–500 characters.' });
    }
    message.replies = message.replies || [];
    message.replies.push({
      id: uid('tmsg_reply'),
      senderId: sender.id,
      senderName: sender.name,
      text: text.trim(),
      timestamp: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/clubhouse/dm', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const { fromPlayerId, toPlayerId, text, replyToMessageId } = req.body as {
      fromPlayerId: string;
      toPlayerId: string;
      text: string;
      replyToMessageId?: unknown;
    };
    const sender = db.players.find(
      (entry) =>
        entry.id === fromPlayerId &&
        entry.email.trim().toLowerCase() === identity.email
    );
    const recipient = db.players.find((entry) => entry.id === toPlayerId);
    const senderLeague = db.leagues.find((entry) => entry.id === sender?.leagueId);
    const recipientLeague = db.leagues.find((entry) => entry.id === recipient?.leagueId);
    const sameLeague = sender?.leagueId === recipient?.leagueId;
    const crossLeaguePublic =
      senderLeague?.visibility !== 'private' &&
      recipientLeague?.visibility !== 'private' &&
      senderLeague?.status !== 'DRAFT' &&
      recipientLeague?.status !== 'DRAFT';
    if (!sender || !recipient || !senderLeague || !recipientLeague || (!sameLeague && !crossLeaguePublic)) {
      return res.status(403).json({ error: 'Choose a public-directory player and send as yourself.' });
    }
    if (!text?.trim()) return res.status(400).json({ error: 'Message required' });
    const repliedTo = replyToMessageId === undefined
      ? undefined
      : typeof replyToMessageId === 'string'
        ? db.directMessages.find(
            (entry) =>
              entry.id === replyToMessageId &&
              ((entry.fromPlayerId === sender.id && entry.toPlayerId === recipient.id) ||
                (entry.fromPlayerId === recipient.id && entry.toPlayerId === sender.id))
          )
        : undefined;
    if (replyToMessageId !== undefined && !repliedTo) {
      return res.status(400).json({ error: 'Choose a message from this conversation to reply to.' });
    }
    db.directMessages.push({
      id: uid('dm'),
      fromPlayerId: sender.id,
      fromName: sender.name,
      toPlayerId: recipient.id,
      toName: recipient.name,
      text: text.trim(),
      timestamp: new Date().toISOString(),
      replyToMessageId: repliedTo?.id,
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/support/tickets', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const leagueId = typeof req.body?.leagueId === 'string' ? req.body.leagueId.trim() : '';
    const contactPlatform = req.body?.contactPlatform === true;
    const category = req.body?.category as SupportTicket['category'];
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const validCategories: SupportTicket['category'][] = [
      'schedules',
      'scores',
      'rosters',
      'payments',
      'conduct',
      'other',
    ];
    if (!contactPlatform && !db.leagues.some((entry) => entry.id === leagueId)) {
      return res.status(400).json({ error: 'Choose a valid league or event.' });
    }
    if (!validCategories.includes(category)) {
      return res.status(400).json({ error: 'Choose a support category.' });
    }
    if (!subject || subject.length > 120 || !text || text.length > 2000) {
      return res.status(400).json({ error: 'Enter a subject (1–120 characters) and message (1–2,000 characters).' });
    }
    const league = db.leagues.find((entry) => entry.id === leagueId);
    const player = league && db.players.find(
      (entry) =>
        entry.leagueId === leagueId &&
        entry.email.trim().toLowerCase() === identity.email.trim().toLowerCase() &&
        !entry.registrationCancelledAt
    );
    const isHost = Boolean(league && league.ownerUserId === identity.userId);
    if (!contactPlatform && !player && !isHost && identity.role !== 'admin') {
      return res.status(403).json({ error: 'Join this competition before opening a support ticket.' });
    }
    const now = new Date().toISOString();
    const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
    const authorName =
      identity.role === 'admin'
        ? 'Platform Support'
        : player?.name || profile?.brandName || identity.email;
    const authorRole: SupportTicket['messages'][number]['authorRole'] =
      identity.role === 'admin'
        ? 'admin'
        : isHost || identity.role === 'host-admin'
          ? 'host-admin'
          : 'player';
    const ticket: SupportTicket = {
      id: uid('support'),
      leagueId: contactPlatform ? '' : leagueId,
      createdByUserId: identity.userId,
      createdByEmail: identity.email,
      createdByName: authorName,
      category,
      subject,
      status: 'open',
      escalatedToPlatform:
        contactPlatform ||
        (identity.role === 'host-admin' && isHost && req.body?.escalateToPlatform === true),
      createdAt: now,
      updatedAt: now,
      messages: [{
        id: uid('support_message'),
        authorUserId: identity.userId,
        authorName,
        authorRole,
        text,
        createdAt: now,
      }],
    };
    db.supportTickets = db.supportTickets || [];
    db.supportTickets.push(ticket);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/support/tickets/:id/reply', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const ticket = db.supportTickets?.find((entry) => entry.id === req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Support ticket not found.' });
    const league = db.leagues.find((entry) => entry.id === ticket?.leagueId);
    if (!league && !(ticket.escalatedToPlatform && !ticket.leagueId)) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }
    const isHost = Boolean(league && league.ownerUserId === identity.userId);
    const isRequester = ticket.createdByUserId === identity.userId;
    if (identity.role !== 'admin' && !isHost && !isRequester) {
      return res.status(403).json({ error: 'You do not have access to this support ticket.' });
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 2000) {
      return res.status(400).json({ error: 'Enter a reply of 1–2,000 characters.' });
    }
    const profile = db.hostProfiles.find((entry) => entry.userId === identity.userId);
    const player = db.players.find(
      (entry) =>
        entry.leagueId === ticket.leagueId &&
        entry.email.trim().toLowerCase() === identity.email.trim().toLowerCase() &&
        !entry.registrationCancelledAt
    );
    const authorRole: SupportTicket['messages'][number]['authorRole'] =
      identity.role === 'admin'
        ? 'admin'
        : isHost || identity.role === 'host-admin'
          ? 'host-admin'
          : 'player';
    ticket.messages.push({
      id: uid('support_message'),
      authorUserId: identity.userId,
      authorName:
        identity.role === 'admin'
          ? 'Platform Support'
          : player?.name || profile?.brandName || identity.email,
      authorRole,
      text,
      createdAt: new Date().toISOString(),
    });
    if (isRequester && ticket.status === 'resolved') ticket.status = 'open';
    ticket.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/support/tickets/:id/escalate', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const ticket = db.supportTickets?.find((entry) => entry.id === req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Support ticket not found.' });
    const league = db.leagues.find((entry) => entry.id === ticket?.leagueId);
    if (!league) return res.status(404).json({ error: 'Support ticket not found.' });
    if (identity.role !== 'admin' && league.ownerUserId !== identity.userId) {
      return res.status(403).json({ error: 'Only this competition host can escalate the ticket.' });
    }
    ticket.escalatedToPlatform = true;
    ticket.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/support/tickets/:id/resolve', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const ticket = db.supportTickets?.find((entry) => entry.id === req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Support ticket not found.' });
    const league = db.leagues.find((entry) => entry.id === ticket?.leagueId);
    if (!league && !(ticket.escalatedToPlatform && !ticket.leagueId)) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }
    const isHost = Boolean(league && league.ownerUserId === identity.userId);
    if (
      identity.role !== 'admin' &&
      !isHost &&
      ticket.createdByUserId !== identity.userId
    ) {
      return res.status(403).json({ error: 'You do not have access to this support ticket.' });
    }
    ticket.status = 'resolved';
    ticket.updatedAt = new Date().toISOString();
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/clubhouse/rsvp', (req, res) => {
    const { matchId, teamId, playerId, playerName, status } = req.body as {
      matchId: string;
      teamId: string;
      playerId: string;
      playerName: string;
      status: 'IN' | 'OUT' | 'MAYBE';
    };
    const match = db.matches.find((entry) => entry.id === matchId);
    const player = db.players.find((entry) => entry.id === playerId);
    if (
      !match ||
      match.status !== 'Scheduled' ||
      match.scheduleAlertStatus === 'Cancelled' ||
      (match.homeTeamId !== teamId && match.awayTeamId !== teamId) ||
      !player ||
      player.teamId !== teamId
    ) {
      return res.status(400).json({ error: 'RSVP must be submitted by a player on a team in a scheduled match.' });
    }
    const lastPlayed = db.matches
      .filter(
        (entry) =>
          entry.leagueId === match.leagueId &&
          entry.status === 'Final' &&
          (entry.homeTeamId === teamId || entry.awayTeamId === teamId)
      )
      .sort((a, b) => new Date(b.scheduledDate).getTime() - new Date(a.scheduledDate).getTime())[0];
    if (lastPlayed) {
      const opensAt = new Date(lastPlayed.scheduledDate);
      opensAt.setDate(opensAt.getDate() + 1);
      opensAt.setHours(0, 0, 0, 0);
      if (Date.now() < opensAt.getTime()) {
        return res.status(400).json({ error: 'RSVP opens the day after your previous game.' });
      }
    }
    const existing = db.rsvps.find(
      (r) => r.matchId === matchId && r.teamId === teamId && r.playerId === playerId
    );
    if (existing) {
      existing.status = status;
    } else {
      db.rsvps.push({ matchId, teamId, playerId, playerName, status });
    }
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/matches/:id/press-conference', (req, res) => {
    const match = db.matches.find((entry) => entry.id === req.params.id);
    if (!match || match.status !== 'Final') {
      return res.status(400).json({ error: 'Press conferences are available after a match is final.' });
    }
    const { teamId, captainId, statement } = req.body as {
      teamId: string;
      captainId: string;
      statement: string;
    };
    const team = db.teams.find((entry) => entry.id === teamId);
    const captain = db.players.find(
      (entry) => entry.id === captainId && entry.teamId === teamId && entry.isCaptain
    );
    if (
      !team ||
      (match.homeTeamId !== teamId && match.awayTeamId !== teamId) ||
      !captain
    ) {
      return res.status(403).json({ error: 'Only a captain from a team in this match can post a statement.' });
    }
    if (!statement?.trim() || statement.trim().length > 500) {
      return res.status(400).json({ error: 'Write a statement of 1–500 characters.' });
    }
    db.pressConferences = db.pressConferences || [];
    const existing = db.pressConferences.find(
      (entry) => entry.matchId === match.id && entry.teamId === team.id
    );
    const pressConference: MatchPressConference = {
      matchId: match.id,
      teamId: team.id,
      teamName: team.name,
      captainId: captain.id,
      captainName: captain.name,
      statement: statement.trim(),
      createdAt: new Date().toISOString(),
    };
    if (existing) Object.assign(existing, pressConference);
    else db.pressConferences.unshift(pressConference);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/matches/:id/reactions', (req, res) => {
    const match = db.matches.find((entry) => entry.id === req.params.id);
    if (!match || match.status !== 'Final') {
      return res.status(400).json({ error: 'Reactions are available after a match is final.' });
    }
    const { playerId, emoji } = req.body as {
      playerId: string;
      emoji: MatchReaction['emoji'];
    };
    const player = db.players.find((entry) => entry.id === playerId);
    if (
      !player ||
      (match.homeTeamId !== player.teamId && match.awayTeamId !== player.teamId) ||
      !['👍', '👎', '🔥', '👏', '💪', '😮', '❤️'].includes(emoji)
    ) {
      return res.status(400).json({ error: 'Choose a valid reaction as a player in this match.' });
    }
    db.matchReactions = db.matchReactions || [];
    const existing = db.matchReactions.find(
      (entry) => entry.matchId === match.id && entry.playerId === player.id
    );
    const reaction: MatchReaction = {
      matchId: match.id,
      teamId: player.teamId,
      playerId: player.id,
      playerName: player.name,
      emoji,
      createdAt: new Date().toISOString(),
    };
    if (existing) Object.assign(existing, reaction);
    else db.matchReactions.push(reaction);
    saveDatabase(db);
    res.json(db);
  });

  app.get('/api/leagues/:id/match-hype', (req, res) => {
    res.json(
      db.matches
        .filter((match) => match.leagueId === req.params.id)
        .map((match) => ({
          id: match.id,
          hypeCount: match.hypeCount || 0,
          matchOfNight: Boolean(match.matchOfNight),
        }))
    );
  });

  app.post('/api/matches/:id/hype', (req, res) => {
    const match = db.matches.find((entry) => entry.id === req.params.id);
    if (!match || match.status !== 'Scheduled' || match.scheduleAlertStatus === 'Cancelled') {
      return res.status(400).json({ error: 'Hype taps are available for scheduled matches.' });
    }
    match.hypeCount = (match.hypeCount || 0) + 1;
    match.hypeUpdatedAt = new Date().toISOString();
    match.matchOfNight = match.hypeCount >= MATCH_OF_NIGHT_HYPE_THRESHOLD;
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/teams/:id/objectives/claim', (req, res) => {
    const team = db.teams.find((entry) => entry.id === req.params.id);
    if (!team) return res.status(404).json({ error: 'Team not found.' });
    const { matchId, playerId } = req.body as { matchId: string; playerId: string };
    const player = db.players.find((entry) => entry.id === playerId && entry.teamId === team.id);
    const match = db.matches.find((entry) => entry.id === matchId);
    if (!player || !match || match.status !== 'Final') {
      return res.status(400).json({ error: 'A team player can claim an objective after a completed match.' });
    }
    if (match.homeTeamId !== team.id && match.awayTeamId !== team.id) {
      return res.status(400).json({ error: 'That match is not part of this team’s schedule.' });
    }
    db.teamAchievements = db.teamAchievements || [];
    if (db.teamAchievements.some((achievement) => achievement.teamId === team.id && achievement.matchId === match.id)) {
      return res.status(409).json({ error: 'This match objective has already been claimed.' });
    }
    const standingsBeforeMatch = computeServerStandings(team.leagueId, {
      ...db,
      matches: db.matches.filter((entry) => entry.id !== match.id),
    });
    const rank = standingsBeforeMatch.find((row) => row.teamId === team.id)?.rank ?? 99;
    const teamScore = match.homeTeamId === team.id ? match.homeScore ?? 0 : match.awayScore ?? 0;
    const opponentScore = match.homeTeamId === team.id ? match.awayScore ?? 0 : match.homeScore ?? 0;
    const objective = team.seasonObjectiveTitle
      ? {
          title: team.seasonObjectiveTitle,
          description: team.seasonObjectiveDescription || '',
          badge:
            team.seasonObjectiveTitle === 'Champions Standard'
              ? 'Champions Standard'
              : team.seasonObjectiveTitle === 'Climb the Table'
                ? 'Comeback Crew'
                : 'Momentum Maker',
        }
      : getBoardObjective(rank);
    if (!team.seasonObjectiveTitle) {
      team.seasonObjectiveTitle = objective.title;
      team.seasonObjectiveDescription = objective.description;
    }
    const objectiveMet =
      objective.title === 'Champions Standard'
        ? teamScore > opponentScore
        : objective.title === 'Climb the Table'
          ? teamScore >= 1
          : teamScore >= opponentScore;
    if (!objectiveMet) {
      return res.status(400).json({ error: 'The result did not meet this team’s board objective.' });
    }
    const achievement: TeamAchievement = {
      id: uid('ach'),
      leagueId: team.leagueId,
      teamId: team.id,
      matchId: match.id,
      title: objective.title,
      description: objective.description,
      points: 50,
      badge: objective.badge,
      createdAt: new Date().toISOString(),
    };
    db.teamAchievements.unshift(achievement);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/clubhouse/polls', (req, res) => {
    const { teamId, question, createdByName, options, createdByPlayerId } = req.body as {
      teamId: string;
      question: string;
      createdByName: string;
      options: string[];
      createdByPlayerId?: string;
    };
    if (!question?.trim() || !options || options.length < 2) {
      return res.status(400).json({ error: 'Question and at least 2 options required' });
    }
    const team = db.teams.find((entry) => entry.id === teamId);
    const league = db.leagues.find((entry) => entry.id === team?.leagueId);
    if (!team || !league || !db.players.some((player) => player.id === createdByPlayerId && player.teamId === team.id)) {
      return res.status(403).json({ error: 'A player on this team must create the poll.' });
    }
    if (league.status !== 'LIVE') {
      return res.status(400).json({ error: 'Polls are available only while this event is live.' });
    }
    db.polls.unshift({
      id: uid('poll'),
      teamId,
      leagueId: league.id,
      week: league.currentWeek,
      question: question.trim(),
      createdByName: createdByName.trim(),
      options: options.map((lbl, idx) => ({
        id: `opt_${idx}_${Date.now()}`,
        label: String(lbl).trim().slice(0, 100),
        voterIds: [],
      })),
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/clubhouse/polls/:id/vote', (req, res) => {
    const poll = db.polls.find((p) => p.id === req.params.id);
    if (!poll) return res.status(404).json({ error: 'Poll not found' });
    const { optionId, playerId } = req.body as { optionId: string; playerId: string };
    const player = db.players.find((entry) => entry.id === playerId);
    const league = db.leagues.find((entry) => entry.id === poll.leagueId);
    if (
      !player ||
      player.teamId !== poll.teamId ||
      !league ||
      league.status !== 'LIVE' ||
      poll.week !== league.currentWeek
    ) {
      return res.status(403).json({ error: 'This poll is closed or you are not on this team.' });
    }
    if (!poll.options.some((option) => option.id === optionId)) {
      return res.status(400).json({ error: 'Choose a valid poll option.' });
    }
    for (const opt of poll.options) {
      opt.voterIds = opt.voterIds.filter((id) => id !== playerId);
      if (opt.id === optionId) opt.voterIds.push(playerId);
    }
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/leagues/:id/news', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (db.communityPostingMode === 'admin-only' && identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can post to the Community right now.' });
    }
    const league = db.leagues.find((entry) => entry.id === req.params.id);
    const { authorName, kind, text, options, imageUrl } = req.body as {
      authorName?: string;
      kind: 'message' | 'poll';
      text?: unknown;
      options?: string[];
      imageUrl?: unknown;
    };
    const cleanText = typeof text === 'string' ? text.trim() : '';
    const communityImageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
    const pollOptions = Array.isArray(options)
      ? options
          .filter((option): option is string => typeof option === 'string')
          .map((option) => option.trim().slice(0, 100))
          .filter(Boolean)
      : [];
    if (!league) return res.status(404).json({ error: 'League not found.' });
    if (kind === 'poll' && league.status !== 'LIVE') {
      return res.status(400).json({ error: 'Polls are available only while this event is live.' });
    }
    const player = db.players.find(
      (entry) =>
        entry.leagueId === league.id &&
        entry.email.trim().toLowerCase() === identity.email
    );
    const team = db.teams.find((entry) => entry.id === player?.teamId);
    const displayName = player?.name || (typeof authorName === 'string' ? authorName.trim().slice(0, 60) : '');
    if (!displayName) return res.status(400).json({ error: 'Enter a community display name.' });
    if (imageUrl !== undefined && (
      typeof imageUrl !== 'string' ||
      imageUrl.length > 256 ||
      !isValidCommunityImageUrl(communityImageUrl)
    )) {
      return res.status(400).json({ error: 'Choose a valid uploaded community image.' });
    }
    if (
      cleanText.length > 1000 ||
      (kind === 'poll' && !cleanText) ||
      (!cleanText && !communityImageUrl)
    ) {
      return res.status(400).json({ error: 'Write a post or attach an image. Polls need a question.' });
    }
    if (kind === 'poll' && pollOptions.length < 2) {
      return res.status(400).json({ error: 'A poll needs at least two options.' });
    }
    pruneExpiredCommunityPosts();
    db.newsPosts = db.newsPosts || [];
    db.newsPosts.unshift({
      id: uid('news'),
      leagueId: league.id,
      sport: league.sport,
      week: league.currentWeek,
      teamId: team?.id || '',
      teamName: team?.name || 'Community',
      authorPlayerId: identity.userId,
      authorName: displayName,
      kind: kind === 'poll' ? 'poll' : 'message',
      text: cleanText,
      imageUrl: communityImageUrl || undefined,
      options:
        kind === 'poll'
          ? pollOptions.map((label, index) => ({
              id: `news_opt_${index}_${Date.now()}`,
              label,
              voterIds: [],
            }))
          : undefined,
      comments: [],
      reactions: [],
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/community/news', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (db.communityPostingMode === 'admin-only' && identity.role !== 'admin') {
      return res.status(403).json({ error: 'Only an administrator can post to the Community right now.' });
    }
    const { authorName, kind, text, options, imageUrl, sport } = req.body as {
      authorName?: string;
      kind: 'message' | 'poll';
      text?: unknown;
      options?: string[];
      imageUrl?: unknown;
      sport?: HostSport;
    };
    const cleanText = typeof text === 'string' ? text.trim() : '';
    const communityImageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
    const pollOptions = Array.isArray(options)
      ? options
          .filter((option): option is string => typeof option === 'string')
          .map((option) => option.trim().slice(0, 100))
          .filter(Boolean)
      : [];
    if (kind === 'poll' && !db.leagues.some((entry) => entry.status === 'LIVE')) {
      return res.status(400).json({ error: 'Community polls are available only while an event is live.' });
    }
    const displayName = typeof authorName === 'string' ? authorName.trim().slice(0, 60) : '';
    if (!displayName) return res.status(400).json({ error: 'Enter a community display name.' });
    if (imageUrl !== undefined && (
      typeof imageUrl !== 'string' ||
      imageUrl.length > 256 ||
      !isValidCommunityImageUrl(communityImageUrl)
    )) {
      return res.status(400).json({ error: 'Choose a valid uploaded community image.' });
    }
    if (
      cleanText.length > 1000 ||
      (kind === 'poll' && !cleanText) ||
      (!cleanText && !communityImageUrl)
    ) {
      return res.status(400).json({ error: 'Write a post or attach an image. Polls need a question.' });
    }
    if (kind === 'poll' && pollOptions.length < 2) {
      return res.status(400).json({ error: 'A poll needs at least two options.' });
    }
    pruneExpiredCommunityPosts();
    db.newsPosts = db.newsPosts || [];
    db.newsPosts.unshift({
      id: uid('news'),
      leagueId: 'community',
      isGlobal: true,
      sport: ['soccer', 'basketball', 'volleyball'].includes(String(sport))
        ? sport
        : undefined,
      week: 0,
      teamId: '',
      teamName: 'Community',
      authorPlayerId: identity.userId,
      authorName: displayName,
      kind: kind === 'poll' ? 'poll' : 'message',
      text: cleanText,
      imageUrl: communityImageUrl || undefined,
      options:
        kind === 'poll'
          ? pollOptions.map((label, index) => ({
              id: `news_opt_${index}_${Date.now()}`,
              label,
              voterIds: [],
            }))
          : undefined,
      comments: [],
      reactions: [],
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/community/follows', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const { action, leagueId, lastNotifiedAt } = req.body as {
      action?: 'follow' | 'unfollow' | 'acknowledge';
      leagueId?: string;
      lastNotifiedAt?: string;
    };
    const league = db.leagues.find((entry) => entry.id === leagueId);
    if (!league || league.visibility === 'private' || league.unpublishedAt || league.status === 'DRAFT') {
      return res.status(404).json({ error: 'This public league is not available to follow.' });
    }
    db.communityFollows = db.communityFollows || [];
    const followIndex = db.communityFollows.findIndex(
      (entry) => entry.userId === identity.userId && entry.leagueId === league.id
    );
    if (action === 'follow') {
      if (followIndex < 0) {
        const now = new Date().toISOString();
        db.communityFollows.push({
          userId: identity.userId,
          leagueId: league.id,
          followedAt: now,
          lastNotifiedAt: now,
        });
      }
    } else if (action === 'unfollow') {
      if (followIndex >= 0) db.communityFollows.splice(followIndex, 1);
    } else if (action === 'acknowledge') {
      const timestamp = typeof lastNotifiedAt === 'string' ? Date.parse(lastNotifiedAt) : NaN;
      if (!Number.isFinite(timestamp) || timestamp > Date.now()) {
        return res.status(400).json({ error: 'Provide a valid community update timestamp.' });
      }
      if (followIndex < 0) return res.status(404).json({ error: 'You are not following this league.' });
      const follow = db.communityFollows[followIndex];
      if (timestamp > Date.parse(follow.lastNotifiedAt)) {
        follow.lastNotifiedAt = new Date(timestamp).toISOString();
      }
    } else {
      return res.status(400).json({ error: 'Choose follow, unfollow, or acknowledge.' });
    }
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/news/:id/comment', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (pruneExpiredCommunityPosts()) saveDatabase(db);
    const post = (db.newsPosts || []).find((entry) => entry.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'News post not found.' });
    const { authorName, text } = req.body as { authorName?: string; text: string };
    const player = db.players.find(
      (entry) =>
        entry.leagueId === post.leagueId &&
        entry.email.trim().toLowerCase() === identity.email
    );
    const displayName = player?.name || (typeof authorName === 'string' ? authorName.trim().slice(0, 60) : '');
    if (!displayName) return res.status(400).json({ error: 'Enter a community display name.' });
    if (!text?.trim() || text.trim().length > 500) {
      return res.status(400).json({ error: 'Write a reply of 1–500 characters.' });
    }
    post.comments.push({
      id: uid('comment'),
      playerId: identity.userId,
      playerName: displayName,
      text: text.trim(),
      createdAt: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/news/:id/vote', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (pruneExpiredCommunityPosts()) saveDatabase(db);
    const post = (db.newsPosts || []).find((entry) => entry.id === req.params.id);
    const isGlobalPost =
      Boolean(post?.isGlobal) ||
      Boolean(post && !db.leagues.some((entry) => entry.id === post.leagueId));
    const associatedLeague = post && db.leagues.find((entry) => entry.id === post.leagueId);
    const pollEventIsLive = isGlobalPost
      ? db.leagues.some((entry) => entry.status === 'LIVE')
      : associatedLeague?.status === 'LIVE';
    if (
      !post ||
      post.kind !== 'poll' ||
      !pollEventIsLive ||
      (!isGlobalPost && post.week !== db.leagues.find((entry) => entry.id === post.leagueId)?.currentWeek)
    ) {
      return res.status(404).json({ error: 'This poll is closed.' });
    }
    const { optionId } = req.body as { optionId: string };
    if (!post.options?.some((option) => option.id === optionId)) {
      return res.status(400).json({ error: 'Choose a valid poll option.' });
    }
    for (const option of post.options) {
      option.voterIds = option.voterIds.filter((id) => id !== identity.userId);
      if (option.id === optionId) option.voterIds.push(identity.userId);
    }
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/news/:id/reaction', async (req, res) => {
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (pruneExpiredCommunityPosts()) saveDatabase(db);
    const post = (db.newsPosts || []).find((entry) => entry.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'News post not found.' });
    const { emoji } = req.body as { emoji: string };
    if (!['👍', '👎', '🔥', '😂', '⚽'].includes(emoji)) {
      return res.status(400).json({ error: 'Choose a supported community reaction.' });
    }
    post.reactions = post.reactions || [];
    for (const reaction of post.reactions) {
      reaction.playerIds = reaction.playerIds.filter((id) => id !== identity.userId);
    }
    let reaction = post.reactions.find((entry) => entry.emoji === emoji);
    if (!reaction) {
      reaction = { emoji, playerIds: [] };
      post.reactions.push(reaction);
    }
    reaction.playerIds.push(identity.userId);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/clubhouse/motm', (req, res) => {
    const { matchId, teamId, voterPlayerId, nomineePlayerId } = req.body as {
      matchId: string;
      teamId: string;
      voterPlayerId: string;
      nomineePlayerId: string;
    };
    const already = db.motmVotes.find(
      (v) => v.matchId === matchId && v.voterPlayerId === voterPlayerId
    );
    if (already) return res.status(400).json({ error: 'You already voted for MOTM in this match.' });
    db.motmVotes.push({ matchId, teamId, voterPlayerId, nomineePlayerId });
    const nominee = db.players.find((p) => p.id === nomineePlayerId);
    if (nominee) nominee.motmAwards = (nominee.motmAwards ?? 0) + 1;
    saveDatabase(db);
    res.json(db);
  });

  // Opponent Matchday Chat ("Pre-Game Lobby")
  app.post('/api/opponent-chat', (req, res) => {
    const { matchId, senderPlayerId, senderName, teamName, text, replyToMessageId } = req.body as {
      matchId: string;
      senderPlayerId: string;
      senderName: string;
      teamName: string;
      text: string;
      replyToMessageId?: string;
    };
    const match = db.matches.find((entry) => entry.id === matchId);
    const sender = db.players.find((entry) => entry.id === senderPlayerId);
    if (!match || !sender || (match.homeTeamId !== sender.teamId && match.awayTeamId !== sender.teamId)) {
      return res.status(403).json({ error: 'Only players from the teams in this match can use its lobby.' });
    }
    if (db.mutedPlayerIds.includes(senderPlayerId)) {
      return res.status(403).json({ error: 'Player is muted in Matchday Lobby.' });
    }
    if (!text?.trim()) return res.status(400).json({ error: 'Message text required' });
    if (
      replyToMessageId &&
      !db.opponentMessages.some((message) => message.id === replyToMessageId && message.matchId === matchId)
    ) {
      return res.status(400).json({ error: 'Choose a reply from this match lobby.' });
    }
    db.opponentMessages.push({
      id: uid('op'),
      matchId,
      senderPlayerId,
      senderName,
      teamName,
      text: text.trim(),
      replyToMessageId,
      timestamp: new Date().toISOString(),
    });
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/opponent-chat/:id/report', (req, res) => {
    const msg = db.opponentMessages.find((m) => m.id === req.params.id);
    if (!msg) return res.status(404).json({ error: 'Message not found' });
    msg.reported = true;
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/opponent-chat/mute', (req, res) => {
    const { playerId } = req.body as { playerId: string };
    if (playerId && !db.mutedPlayerIds.includes(playerId)) {
      db.mutedPlayerIds.push(playerId);
    }
    saveDatabase(db);
    res.json(db);
  });

  const refreshPlayerSuspensions = (playerIds: Set<string>): void => {
    for (const playerId of playerIds) {
      const player = db.players.find((entry) => entry.id === playerId);
      if (!player) continue;
      const completedMatches = db.matches
        .filter((match) => match.leagueId === player.leagueId && match.status === 'Final')
        .sort((left, right) =>
          left.week - right.week ||
          left.scheduledDate.localeCompare(right.scheduledDate) ||
          (parseScheduledMinutes(left.scheduledTime) ?? 0) -
            (parseScheduledMinutes(right.scheduledTime) ?? 0)
        );
      let suspended = false;
      for (const match of completedMatches) {
        const playerAppeared = match.playedPlayerIds?.includes(playerId) || false;
        if (suspended && playerAppeared) suspended = false;
        const playerEvents = match.events.filter((event) => event.playerId === playerId);
        const yellowCount = playerEvents.filter((event) => event.type === 'Yellow').length;
        if (playerEvents.some((event) => event.type === 'Red') || yellowCount >= 2) {
          suspended = true;
        }
      }
      player.suspendedNextMatch = suspended;
    }
  };

  const finalizeMatchResult = (
    match: Match,
    result: {
      homeScore: number;
      awayScore: number;
      events: MatchEvent[];
      loanAppearancePlayerIds?: string[];
    }
  ): void => {
    const { homeScore, awayScore, events, loanAppearancePlayerIds } = result;

    match.homeScore = homeScore;
    match.awayScore = awayScore;
    match.status = 'Final';
    match.events = events || [];
    match.loanAppearancePlayerIds = loanAppearancePlayerIds || [];
    delete match.scoreProposal;

    const activeLoans = db.transfers.filter(
      (tr) => tr.kind === 'loan' && tr.status === 'Active' && (tr.gamesRemaining ?? 0) > 0
    );

    const homeRoster = db.players.filter((p) => p.teamId === match.homeTeamId);
    const awayRoster = db.players.filter((p) => p.teamId === match.awayTeamId);
    const homePlayedPlayerIds = homeRoster
      .filter(
        (player) =>
          !activeLoans.some(
            (loan) =>
              loan.lendingTeamId === player.teamId && loan.loanPlayerIds?.includes(player.id)
          )
      )
      .map((player) => player.id);
    const awayPlayedPlayerIds = awayRoster
      .filter(
        (player) =>
          !activeLoans.some(
            (loan) =>
              loan.lendingTeamId === player.teamId && loan.loanPlayerIds?.includes(player.id)
          )
      )
      .map((player) => player.id);

    for (const playerId of match.loanAppearancePlayerIds) {
      const loan = activeLoans.find(
        (entry) =>
          entry.loanPlayerIds?.includes(playerId) &&
          (entry.borrowingTeamId === match.homeTeamId ||
            entry.borrowingTeamId === match.awayTeamId)
      );
      if (!loan) continue;
      const playedIds =
        loan.borrowingTeamId === match.homeTeamId ? homePlayedPlayerIds : awayPlayedPlayerIds;
      if (!playedIds.includes(playerId)) playedIds.push(playerId);
    }

    match.teamPlayedPlayerIds = {
      [match.homeTeamId]: homePlayedPlayerIds,
      [match.awayTeamId]: awayPlayedPlayerIds,
    };
    match.playedPlayerIds = Array.from(
      new Set([...homePlayedPlayerIds, ...awayPlayedPlayerIds])
    );
    match.rosterRevisionSnapshot = {
      [match.homeTeamId]:
        db.teams.find((team) => team.id === match.homeTeamId)?.rosterRevision ?? 0,
      [match.awayTeamId]:
        db.teams.find((team) => team.id === match.awayTeamId)?.rosterRevision ?? 0,
    };

    for (const p of [...homeRoster, ...awayRoster]) {
      const lockedOut = activeLoans.some(
        (ln) => ln.lendingTeamId === p.teamId && ln.loanPlayerIds?.includes(p.id)
      );
      if (!lockedOut) {
        p.gamesPlayed += 1;
        if (
          (p.teamId === match.homeTeamId && match.homeScore > match.awayScore) ||
          (p.teamId === match.awayTeamId && match.awayScore > match.homeScore)
        ) {
          p.wins = (p.wins ?? 0) + 1;
        }
        if (
          p.position === 'GK' &&
          ((p.teamId === match.homeTeamId && match.awayScore === 0) ||
            (p.teamId === match.awayTeamId && match.homeScore === 0))
        ) {
          p.cleanSheets = (p.cleanSheets ?? 0) + 1;
        }
      }
    }

    for (const pid of match.loanAppearancePlayerIds) {
      const lp = db.players.find((p) => p.id === pid);
      if (lp) lp.gamesPlayed += 1;
    }

    for (const ev of match.events) {
      const pl = db.players.find((p) => p.id === ev.playerId);
      if (!pl) continue;
      if (ev.type === 'Goal') pl.goals += 1;
      if (ev.type === 'Yellow') pl.yellowCards += 1;
      if (ev.type === 'Red') {
        pl.redCards += 1;
      }
      if (ev.type === 'Foul') pl.foulsCommitted = (pl.foulsCommitted || 0) + 1;
      if (ev.type === 'Technical') pl.technicals = (pl.technicals || 0) + 1;
    }
    refreshPlayerSuspensions(
      new Set([...(match.playedPlayerIds || []), ...match.events.map((event) => event.playerId)])
    );

    const nowIso = new Date().toISOString();
    for (const loan of activeLoans) {
      if (loan.leagueId !== match.leagueId) continue;
      const borrowingPlayed =
        loan.borrowingTeamId === match.homeTeamId || loan.borrowingTeamId === match.awayTeamId;
      if (!borrowingPlayed) continue;

      const appearedIds = (loan.loanPlayerIds || []).filter((pid) =>
        match.loanAppearancePlayerIds.includes(pid)
      );
      const creditedId = appearedIds[0] || loan.loanPlayerIds?.[0] || '';
      const creditedPlayer = db.players.find((p) => p.id === creditedId);

      loan.gamesRemaining = Math.max(0, (loan.gamesRemaining ?? 4) - 1);
      loan.gameLogs = loan.gameLogs || [];
      loan.gameLogs.push({
        matchId: match.id,
        playerId: creditedId,
        playerName: creditedPlayer ? creditedPlayer.name : 'Loan Slot',
        date: nowIso,
      });

      if (loan.gamesRemaining === 0) {
        loan.status = 'Completed';
        loan.completedAt = nowIso;
        const lendTeam = db.teams.find((t) => t.id === loan.lendingTeamId);
        const names: string[] = [];
        for (const pid of loan.loanPlayerIds || []) {
          const p = db.players.find((pl) => pl.id === pid);
          if (p) {
            p.activeLoanId = null;
            p.lastMarketActionAt = nowIso;
            names.push(p.name);
          }
        }
        db.doneDeals.unshift({
          id: uid('dd'),
          leagueId: loan.leagueId,
          kind: 'loan_return',
          summary: `Loan Completed (4/4): ${names.join(', ')} returned to ${lendTeam?.name}`,
          details: 'Automatic return after 4th game · Parent club eligibility restored',
          timestamp: nowIso,
        });
      }
    }

    if (match.winnerAdvancesToMatchId && match.winnerAdvancesToSide) {
      const winnerIsHome = match.homeScore > match.awayScore;
      const winnerId =
        winnerIsHome ? match.homeTeamId : match.awayTeamId;
      const winnerName =
        winnerIsHome ? match.homeTeamName : match.awayTeamName;
      const nextMatch = db.matches.find((entry) => entry.id === match.winnerAdvancesToMatchId);
      if (nextMatch) {
        if (match.winnerAdvancesToSide === 'home') {
          nextMatch.homeTeamId = winnerId;
          nextMatch.homeTeamName = winnerName;
        } else {
          nextMatch.awayTeamId = winnerId;
          nextMatch.awayTeamName = winnerName;
        }
      }
    } else if (match.stage === 'Semifinal' && match.homeScore !== match.awayScore) {
      const winnerIsHome = match.homeScore > match.awayScore;
      const winnerId = winnerIsHome ? match.homeTeamId : match.awayTeamId;
      const winnerName = winnerIsHome ? match.homeTeamName : match.awayTeamName;
      const finalMatch = db.matches.find((entry) => entry.leagueId === match.leagueId && entry.stage === 'Final');
      if (finalMatch && match.bracketSlot === 'SF1') {
        finalMatch.homeTeamId = winnerId;
        finalMatch.homeTeamName = winnerName.replace(/\s*\(#\d+\)/, '');
      } else if (finalMatch && match.bracketSlot === 'SF2') {
        finalMatch.awayTeamId = winnerId;
        finalMatch.awayTeamName = winnerName.replace(/\s*\(#\d+\)/, '');
      }
    }

    const matchLeague = db.leagues.find((league) => league.id === match.leagueId);
    const transferWindowOpenWeek = matchLeague?.transferWindowOpenWeek ?? 1;
    if (matchLeague && match.week >= transferWindowOpenWeek) {
      const currentStandings = computeServerStandings(match.leagueId, db);
      for (const team of db.teams.filter((entry) => entry.leagueId === match.leagueId)) {
        if (team.objectiveUpdatedForTransferWeek === transferWindowOpenWeek) continue;
        const rank = currentStandings.find((row) => row.teamId === team.id)?.rank ?? 99;
        const objective = getBoardObjective(rank);
        team.seasonObjectiveTitle = objective.title;
        team.seasonObjectiveDescription = objective.description;
        team.objectiveUpdatedForTransferWeek = transferWindowOpenWeek;
      }
    } else if (matchLeague) {
      const currentStandings = computeServerStandings(match.leagueId, db);
      for (const team of db.teams.filter((entry) => entry.leagueId === match.leagueId)) {
        if (team.seasonObjectiveTitle) continue;
        const rank = currentStandings.find((row) => row.teamId === team.id)?.rank ?? 99;
        const objective = getBoardObjective(rank);
        team.seasonObjectiveTitle = objective.title;
        team.seasonObjectiveDescription = objective.description;
      }
    }

    if (
      matchLeague &&
      !db.matches.some(
        (entry) =>
          entry.leagueId === matchLeague.id &&
          entry.week === match.week &&
          (entry.stage === 'Regular' || entry.stage === 'Group') &&
          entry.status === 'Scheduled'
      )
    ) {
      matchLeague.currentWeek = Math.max(matchLeague.currentWeek, match.week + 1);
    }

    saveDatabase(db);
  };

  app.post('/api/league-manager/:leagueId/matches/:matchId/result', async (req, res) => {
    const manager = await verifiedLeagueManager(req, res, req.params.leagueId);
    if (!manager) return;
    const match = db.matches.find(
      (entry) => entry.id === req.params.matchId && entry.leagueId === manager.leagueId
    );
    if (!match) return res.status(404).json({ error: 'Match not found in your assigned league.' });
    if (match.scheduleAlertStatus === 'Cancelled') {
      return res.status(409).json({ error: 'This match was cancelled and cannot receive a score.' });
    }
    if (match.homeTeamId.startsWith('pending:') || match.awayTeamId.startsWith('pending:')) {
      return res.status(409).json({ error: 'Both teams must be determined before entering a score.' });
    }
    const home = Number(req.body?.homeScore);
    const away = Number(req.body?.awayScore);
    if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 99 || away > 99) {
      return res.status(400).json({ error: 'Enter valid scores from 0 to 99.' });
    }
    if (match.stage !== 'Regular' && match.stage !== 'Group' && home === away) {
      return res.status(400).json({ error: 'Knockout matches must have a winner.' });
    }
    const rawEvents = req.body?.events === undefined
      ? match.status === 'Final' ? match.events : []
      : req.body.events;
    if (!Array.isArray(rawEvents) || rawEvents.length > 100) {
      return res.status(400).json({ error: 'Submit no more than 100 valid match events.' });
    }
    const eventTypes: MatchEvent['type'][] = ['Goal', 'Yellow', 'Red', 'Foul', 'Technical'];
    const events: MatchEvent[] = [];
    for (const rawEvent of rawEvents) {
      const player = db.players.find(
        (entry) => entry.id === rawEvent?.playerId && entry.leagueId === manager.leagueId
      );
      const teamId = String(rawEvent?.teamId || '');
      const isMatchTeam = teamId === match.homeTeamId || teamId === match.awayTeamId;
      const playedForTeam = Boolean(
        player &&
          (player.teamId === teamId ||
            match.playedPlayerIds?.includes(player.id) ||
            match.teamPlayedPlayerIds?.[teamId]?.includes(player.id) ||
            db.transfers.some(
              (transfer) =>
                transfer.kind === 'loan' &&
                transfer.status === 'Active' &&
                transfer.borrowingTeamId === teamId &&
                transfer.loanPlayerIds?.includes(player.id)
            ))
      );
      if (!player || !isMatchTeam || !playedForTeam || !eventTypes.includes(rawEvent?.type)) {
        return res.status(400).json({ error: 'Match events must reference a player in one of the two teams.' });
      }
      const minute = rawEvent.minute === undefined || rawEvent.minute === ''
        ? undefined
        : Number(rawEvent.minute);
      if (minute !== undefined && (!Number.isInteger(minute) || minute < 0 || minute > 120)) {
        return res.status(400).json({ error: 'Match event minutes must be between 0 and 120.' });
      }
      events.push({
        id: uid('evt'),
        playerId: player.id,
        playerName: player.name,
        teamId,
        type: rawEvent.type,
        minute,
      });
    }

    const isCorrection = match.status === 'Final';
    if (isCorrection) {
      if (!Array.isArray(match.playedPlayerIds)) {
        return res.status(409).json({
          error: 'This older result has no appearance history for a safe correction. Ask an administrator to correct it.',
        });
      }
      const oldHomeScore = match.homeScore ?? 0;
      const oldAwayScore = match.awayScore ?? 0;
      const oldPlayedIds = new Set([
        ...match.playedPlayerIds,
        ...(match.loanAppearancePlayerIds || []),
      ]);
      const sideForPlayer = (playerId: string): string | undefined => {
        if (match.teamPlayedPlayerIds?.[match.homeTeamId]?.includes(playerId)) return match.homeTeamId;
        if (match.teamPlayedPlayerIds?.[match.awayTeamId]?.includes(playerId)) return match.awayTeamId;
        return db.players.find((player) => player.id === playerId)?.teamId;
      };
      for (const playerId of oldPlayedIds) {
        const player = db.players.find((entry) => entry.id === playerId);
        if (!player) continue;
        player.gamesPlayed = Math.max(0, player.gamesPlayed - 1);
        const oldWinner =
          oldHomeScore > oldAwayScore
            ? match.homeTeamId
            : oldAwayScore > oldHomeScore
              ? match.awayTeamId
              : '';
        const oldShutoutSide =
          oldAwayScore === 0
            ? match.homeTeamId
            : oldHomeScore === 0
              ? match.awayTeamId
              : '';
        const side = sideForPlayer(playerId);
        if (side && side === oldWinner) player.wins = Math.max(0, (player.wins || 0) - 1);
        if (player.position === 'GK' && side && side === oldShutoutSide) {
          player.cleanSheets = Math.max(0, (player.cleanSheets || 0) - 1);
        }
      }
      const affectedEventPlayerIds = new Set<string>();
      for (const event of match.events || []) {
        affectedEventPlayerIds.add(event.playerId);
        const player = db.players.find((entry) => entry.id === event.playerId);
        if (!player) continue;
        if (event.type === 'Goal') player.goals = Math.max(0, player.goals - 1);
        if (event.type === 'Yellow') player.yellowCards = Math.max(0, player.yellowCards - 1);
        if (event.type === 'Red') player.redCards = Math.max(0, player.redCards - 1);
        if (event.type === 'Foul') player.foulsCommitted = Math.max(0, (player.foulsCommitted || 0) - 1);
        if (event.type === 'Technical') player.technicals = Math.max(0, (player.technicals || 0) - 1);
      }

      match.homeScore = home;
      match.awayScore = away;
      match.events = events;
      delete match.scoreProposal;
      const newWinner = home > away ? match.homeTeamId : away > home ? match.awayTeamId : '';
      const newShutoutSide = away === 0 ? match.homeTeamId : home === 0 ? match.awayTeamId : '';
      for (const playerId of oldPlayedIds) {
        const player = db.players.find((entry) => entry.id === playerId);
        if (!player) continue;
        player.gamesPlayed += 1;
        const side = sideForPlayer(playerId);
        if (side && side === newWinner) player.wins = (player.wins || 0) + 1;
        if (player.position === 'GK' && side && side === newShutoutSide) {
          player.cleanSheets = (player.cleanSheets || 0) + 1;
        }
        for (const event of events) {
          affectedEventPlayerIds.add(event.playerId);
          const player = db.players.find((entry) => entry.id === event.playerId);
          if (!player) continue;
          if (event.type === 'Goal') player.goals += 1;
          if (event.type === 'Yellow') player.yellowCards += 1;
          if (event.type === 'Red') player.redCards += 1;
          if (event.type === 'Foul') player.foulsCommitted = (player.foulsCommitted || 0) + 1;
          if (event.type === 'Technical') player.technicals = (player.technicals || 0) + 1;
        }
        refreshPlayerSuspensions(affectedEventPlayerIds);
      }
      if (match.winnerAdvancesToMatchId && match.winnerAdvancesToSide && newWinner) {
        const nextMatch = db.matches.find((entry) => entry.id === match.winnerAdvancesToMatchId);
        const winningTeam = db.teams.find((entry) => entry.id === newWinner);
        if (nextMatch && winningTeam) {
          if (match.winnerAdvancesToSide === 'home') {
            nextMatch.homeTeamId = winningTeam.id;
            nextMatch.homeTeamName = winningTeam.name;
          } else {
            nextMatch.awayTeamId = winningTeam.id;
            nextMatch.awayTeamName = winningTeam.name;
          }
        }
      }
    } else {
      finalizeMatchResult(match, {
        homeScore: home,
        awayScore: away,
        events,
        loanAppearancePlayerIds: [],
      });
    }
    saveDatabase(db);
    return res.json({
      db,
      message: isCorrection
        ? 'Score and match events corrected. Standings and suspension flags were recalculated.'
        : 'Final score saved and standings updated.',
    });
  });

  // Official results can be submitted by the scorekeeper; player reports use the proposal flow below.
  app.post('/api/matches/:id/submit-result', async (req, res) => {
    const match = db.matches.find((m) => m.id === req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (match.scheduleAlertStatus === 'Cancelled') {
      return res.status(409).json({ error: 'This match was cancelled and cannot receive a score.' });
    }
    if (match.homeTeamId.startsWith('pending:') || match.awayTeamId.startsWith('pending:')) {
      return res.status(409).json({ error: 'Both teams must be determined before this knockout match can be scored.' });
    }
    if (match.status === 'Final') {
      return res.status(400).json({ error: 'Match result has already been finalized' });
    }
    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    if (!canManageLeague(identity, match.leagueId)) {
      return res.status(403).json({ error: 'Only the platform owner or assigned host can directly finalize a match result.' });
    }
    const { homeScore, awayScore, events, loanAppearancePlayerIds } = req.body as {
      homeScore: number;
      awayScore: number;
      events: MatchEvent[];
      loanAppearancePlayerIds?: string[];
    };
    const home = Number(homeScore);
    const away = Number(awayScore);
    if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 99 || away > 99) {
      return res.status(400).json({ error: 'Enter valid scores from 0 to 99.' });
    }
    if (match.stage !== 'Regular' && match.stage !== 'Group' && home === away) {
      return res.status(400).json({ error: 'Knockout matches must have a winner. Include the shootout result in the score.' });
    }

    finalizeMatchResult(match, {
      homeScore: home,
      awayScore: away,
      events: Array.isArray(events) ? events : [],
      loanAppearancePlayerIds: Array.isArray(loanAppearancePlayerIds) ? loanAppearancePlayerIds : [],
    });
    return res.json(db);
  });

  app.post('/api/matches/:id/propose-result', async (req, res) => {
    const match = db.matches.find((entry) => entry.id === req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    if (match.scheduleAlertStatus === 'Cancelled') {
      return res.status(409).json({ error: 'This match was cancelled and cannot receive a score.' });
    }
    if (match.status === 'Final') {
      return res.status(409).json({ error: 'This match already has a final score.' });
    }
    if (match.homeTeamId.startsWith('pending:') || match.awayTeamId.startsWith('pending:')) {
      return res.status(409).json({ error: 'Both teams must be determined before this knockout match can be scored.' });
    }
    if (match.scoreProposal) {
      return res.status(409).json({ error: 'A score has already been reported. The opposing team must respond first.' });
    }

    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const player = db.players.find(
      (entry) =>
        entry.email.trim().toLowerCase() === identity.email &&
        (entry.teamId === match.homeTeamId || entry.teamId === match.awayTeamId)
    );
    if (!player) {
      return res.status(403).json({ error: 'Only a verified player on one of the teams in this match can report its score.' });
    }

    const { homeScore, awayScore } = req.body as { homeScore: number; awayScore: number };
    const home = Number(homeScore);
    const away = Number(awayScore);
    if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 99 || away > 99) {
      return res.status(400).json({ error: 'Enter valid scores from 0 to 99.' });
    }
    if (match.stage !== 'Regular' && match.stage !== 'Group' && home === away) {
      return res.status(400).json({ error: 'Knockout matches must have a winner. Include the shootout result in the score.' });
    }

    const proposal: MatchScoreProposal = {
      homeScore: home,
      awayScore: away,
      teamId: player.teamId,
      playerId: player.id,
      playerName: player.name,
      submittedAt: new Date().toISOString(),
    };
    match.scoreProposal = proposal;
    saveDatabase(db);
    return res.json(db);
  });

  app.post('/api/matches/:id/respond-to-result', async (req, res) => {
    const match = db.matches.find((entry) => entry.id === req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    if (match.scheduleAlertStatus === 'Cancelled') {
      return res.status(409).json({ error: 'This match was cancelled and cannot receive a score.' });
    }
    if (match.status === 'Final') {
      return res.status(409).json({ error: 'This match already has a final score.' });
    }
    const proposal = match.scoreProposal;
    if (!proposal) return res.status(409).json({ error: 'There is no reported score to review.' });

    const identity = await verifiedIdentity(req, res);
    if (!identity) return;
    const player = db.players.find(
      (entry) =>
        entry.email.trim().toLowerCase() === identity.email &&
        entry.teamId !== proposal.teamId &&
        (entry.teamId === match.homeTeamId || entry.teamId === match.awayTeamId)
    );
    const opposingTeamId =
      proposal.teamId === match.homeTeamId ? match.awayTeamId : match.homeTeamId;
    if (!player || player.teamId !== opposingTeamId) {
      return res.status(403).json({ error: 'Only a verified player on the opposing team can respond to this score.' });
    }

    const { decision } = req.body as { decision: 'accept' | 'reject' };
    if (decision === 'reject') {
      delete match.scoreProposal;
      saveDatabase(db);
      return res.json(db);
    }
    if (decision !== 'accept') {
      return res.status(400).json({ error: 'Choose accept or reject.' });
    }

    finalizeMatchResult(match, {
      homeScore: proposal.homeScore,
      awayScore: proposal.awayScore,
      events: [],
      loanAppearancePlayerIds: [],
    });
    return res.json(db);
  });

  app.post('/api/admin/advance-cooldowns', (_req, res) => {
    const fourDaysAgo = daysAgoIso(4);
    for (const p of db.players) {
      p.lastMarketActionAt = fourDaysAgo;
    }
    for (const t of db.teams) {
      if (t.lastLifelineRequestAt) {
        t.lastLifelineRequestAt = fourDaysAgo;
      }
    }
    saveDatabase(db);
    res.json(db);
  });

  // Co-Ed Champion of Champions Super Cup Admin & Bracket Progression
  app.patch('/api/super-cup', (req, res) => {
    const body = req.body as Partial<ChampionsCupConfig>;
    const prevLinked = JSON.stringify(db.championsCup.linkedLeagueIds);
    Object.assign(db.championsCup, {
      ...body,
      ...(Array.isArray(body.linkedLeagueIds)
        ? {
            linkedLeagueIds: [...new Set(
              body.linkedLeagueIds.filter((id) =>
                db.leagues.some((league) => league.id === id && league.division === 'Co-Ed')
              )
            )],
          }
        : {}),
    });
    if (body.linkedLeagueIds && JSON.stringify(body.linkedLeagueIds) !== prevLinked) {
      const seeds = computeChampionsCupSeeds(
        db.championsCup.linkedLeagueIds,
        db.leagues,
        db.teams,
        db.matches
      );
      db.championsCup.matches = generateAutoScaledCupMatches(seeds);
    }
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/super-cup/generate-bracket', (_req, res) => {
    const seeds = computeChampionsCupSeeds(
      db.championsCup.linkedLeagueIds,
      db.leagues,
      db.teams,
      db.matches
    );
    db.championsCup.matches = generateAutoScaledCupMatches(seeds);
    saveDatabase(db);
    res.json(db);
  });

  app.post('/api/super-cup/matches/:matchId/result', (req, res) => {
    const match = db.championsCup.matches.find((m) => m.id === req.params.matchId);
    if (!match) return res.status(404).json({ error: 'Champions Cup match not found' });
    const { homeScore, awayScore } = req.body as { homeScore: number; awayScore: number };
    const h = Number(homeScore);
    const a = Number(awayScore);
    if (h === a) {
      return res.status(400).json({ error: 'Knockout match cannot end in a draw (enter penalty winner score).' });
    }
    match.homeScore = h;
    match.awayScore = a;
    match.status = 'Final';

    const homeWon = h > a;
    const winId = homeWon ? match.homeTeamId : match.awayTeamId;
    const winName = homeWon ? match.homeTeamName : match.awayTeamName;
    const winSeed = homeWon ? match.homeSeed : match.awaySeed;
    const winDiv = homeWon ? match.homeDivisionLabel : match.awayDivisionLabel;

    if (match.round === 'Quarterfinal') {
      const qfNum = match.id.replace('cup_qf_', '');
      const targetSf = db.championsCup.matches.find((m) => m.awayTeamId === `TBD_QF${qfNum}`);
      if (targetSf) {
        targetSf.awayTeamId = winId;
        targetSf.awayTeamName = winName;
        targetSf.awaySeed = winSeed;
        targetSf.awayDivisionLabel = winDiv;
      }
    } else if (match.round === 'Semifinal') {
      const finalMatch = db.championsCup.matches.find((m) => m.round === 'Final');
      if (finalMatch) {
        if (match.id === 'cup_sf_1' && finalMatch.homeTeamId === 'TBD_SF1') {
          finalMatch.homeTeamId = winId;
          finalMatch.homeTeamName = winName;
          finalMatch.homeSeed = winSeed;
          finalMatch.homeDivisionLabel = winDiv;
        } else if (match.id === 'cup_sf_1' && finalMatch.awayTeamId === 'TBD_SF1') {
          finalMatch.awayTeamId = winId;
          finalMatch.awayTeamName = winName;
          finalMatch.awaySeed = winSeed;
          finalMatch.awayDivisionLabel = winDiv;
        } else if (match.id === 'cup_sf_2') {
          finalMatch.awayTeamId = winId;
          finalMatch.awayTeamName = winName;
          finalMatch.awaySeed = winSeed;
          finalMatch.awayDivisionLabel = winDiv;
        }
      }
    }

    saveDatabase(db);
    res.json(db);
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const runDueBalanceCollection = () => {
    void collectDueLeagueBalances().catch((error) => {
      console.error('Automatic team balance collection failed.', error);
    });
  };
  runDueBalanceCollection();
  const dueBalanceCollectionTimer = setInterval(runDueBalanceCollection, 5 * 60 * 1000);
  dueBalanceCollectionTimer.unref();

  app.use('/uploads', express.static(leagueImageDirectory));

  if (!process.env.VERCEL) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.join(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}

if (!process.env.VERCEL) {
  void createApp()
    .then((app) =>
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`Ball Out Soccer server running at http://localhost:${PORT}`);
      })
    )
    .catch((error: unknown) => {
      console.error('Failed to start Ball Out Soccer server.', error);
      process.exitCode = 1;
    });
}
