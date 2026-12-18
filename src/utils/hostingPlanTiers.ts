import type { HostingLayoutId, HostingPlan } from '../types.ts';

export const HOSTING_LAYOUTS: { id: HostingLayoutId; name: string }[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'spotlight', name: 'Spotlight' },
  { id: 'compact', name: 'Compact' },
  { id: 'editorial', name: 'Editorial' },
  { id: 'scoreboard', name: 'Scoreboard' },
  { id: 'clubhouse', name: 'Clubhouse' },
  { id: 'minimal', name: 'Minimal' },
  { id: 'neon', name: 'Neon' },
  { id: 'tournament', name: 'Tournament' },
  { id: 'academy', name: 'Academy' },
];

export interface HostingPlanTierDetails {
  displayName: string;
  maxEvents: number | null;
  maxTeams: number | null;
  maxPlayers: number | null;
  platformFee: string;
  uiLayouts: number;
  annualPerk: string;
}

export const HOSTING_PLAN_TIER_DETAILS: Record<HostingPlan['id'], HostingPlanTierDetails> = {
  starter: {
    displayName: 'Starter',
    maxEvents: 4,
    maxTeams: 12,
    maxPlayers: 180,
    platformFee: '10%',
    uiLayouts: 2,
    annualPerk: 'Paid gear add-ons available',
  },
  league: {
    displayName: 'Pro Club',
    maxEvents: 10,
    maxTeams: 36,
    maxPlayers: 600,
    platformFee: '6%',
    uiLayouts: 6,
    annualPerk: 'Annual organizer gear pack',
  },
  club: {
    displayName: 'Enterprise',
    maxEvents: null,
    maxTeams: null,
    maxPlayers: null,
    platformFee: 'Custom',
    uiLayouts: 10,
    annualPerk: 'Annual league starter pack',
  },
};

export const DEFAULT_HOSTING_PLANS: HostingPlan[] = [
  {
    id: 'starter',
    name: 'Starter',
    description: 'Everything needed to launch a local sports event.',
    monthlyPriceCad: 49,
    perSeasonPriceCad: 150,
    perEventPriceCad: 150,
    features: [
      'Up to 4 events',
      'Up to 12 teams and 180 players',
      '10% platform fee',
      '2 UI layouts',
      'Public or private listings',
      'Registration, rosters, schedules, and standings',
    ],
    active: true,
  },
  {
    id: 'league',
    name: 'Pro Club',
    description: 'More capacity and tools for established organizers.',
    monthlyPriceCad: 119,
    perSeasonPriceCad: 350,
    perEventPriceCad: 350,
    features: [
      'Up to 10 events',
      'Up to 36 teams and 600 players',
      '6% platform fee',
      '6 UI layouts',
      'Annual organizer gear pack',
      'Public or private listings',
      'Registration, rosters, schedules, and standings',
    ],
    active: true,
  },
  {
    id: 'club',
    name: 'Enterprise',
    description: 'Flexible capacity and branding for large organizations.',
    monthlyPriceCad: 249,
    perSeasonPriceCad: 800,
    perEventPriceCad: 800,
    features: [
      'Unlimited events and teams',
      'Custom platform fee',
      '10 UI layouts',
      'Custom URL slug',
      'Annual league starter pack',
      'Public or private listings',
      'Registration, rosters, schedules, and standings',
    ],
    active: true,
  },
];
