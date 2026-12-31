import type { HostingAddon, HostingLayoutId, HostingPlan, LinkLeagueOffering } from '../types.ts';
import type { HostingFeature } from '../types.ts';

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
  platformFeePercent: number;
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
    platformFeePercent: 10,
    uiLayouts: 2,
    annualPerk: 'Paid gear add-ons available',
  },
  league: {
    displayName: 'Pro Club',
    maxEvents: 10,
    maxTeams: 36,
    maxPlayers: 600,
    platformFee: '6%',
    platformFeePercent: 6,
    uiLayouts: 6,
    annualPerk: 'Annual organizer gear pack',
  },
  club: {
    displayName: 'Enterprise',
    maxEvents: null,
    maxTeams: null,
    maxPlayers: null,
    platformFee: '4%',
    platformFeePercent: 4,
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
    perEventPriceCad: null,
    promoPriceCad: null,
    promoPurchaseTermMonths: 4,
    promoTargetPlanId: null,
    promoTermMonths: 4,
    maxEvents: 4,
    maxTeams: 12,
    maxPlayers: 180,
    platformFee: '10%',
    platformFeePercent: 10,
    uiLayouts: 2,
    annualPerk: 'Paid gear add-ons available',
    features: [
      'Up to 4 events',
      'Up to 12 teams and 180 players',
      '10% platform fee',
      '2 UI layouts',
      'Public or private listings',
      'Registration, rosters, schedules, and standings',
      'Team and opponent messaging',
    ],
    active: true,
  },
  {
    id: 'league',
    name: 'Pro Club',
    description: 'More capacity and tools for established organizers.',
    monthlyPriceCad: 119,
    perSeasonPriceCad: 350,
    perEventPriceCad: null,
    promoPriceCad: null,
    promoPurchaseTermMonths: 4,
    promoTargetPlanId: null,
    promoTermMonths: 4,
    maxEvents: 10,
    maxTeams: 36,
    maxPlayers: 600,
    platformFee: '6%',
    platformFeePercent: 6,
    uiLayouts: 6,
    annualPerk: 'Annual organizer gear pack',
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
    perEventPriceCad: null,
    promoPriceCad: null,
    promoPurchaseTermMonths: 4,
    promoTargetPlanId: null,
    promoTermMonths: 4,
    maxEvents: null,
    maxTeams: null,
    maxPlayers: null,
    platformFee: '4%',
    platformFeePercent: 4,
    uiLayouts: 10,
    annualPerk: 'Annual league starter pack',
    features: [
      'Unlimited events and teams',
      '4% platform fee',
      '10 UI layouts',
      'Custom URL slug',
      'Annual league starter pack',
      'Public or private listings',
      'Registration, rosters, schedules, and standings',
    ],
    active: true,
  },
];

export const DEFAULT_HOSTING_FEATURES: HostingFeature[] = [
  { id: 'overview', title: 'Host dashboard overview', description: 'See plan access, event capacity, usage, and billing renewal details.', planIds: ['starter', 'league', 'club'] },
  { id: 'events', title: 'Create leagues, tournaments & pickup runs', description: 'Host supported soccer, basketball, and volleyball events.', planIds: ['starter', 'league', 'club'] },
  { id: 'registrations', title: 'Registration & rosters', description: 'Accept team, solo, and split registration workflows.', planIds: ['starter', 'league', 'club'] },
  { id: 'schedules', title: 'Schedules & standings', description: 'Publish fixtures, scores, tables, and match details.', planIds: ['starter', 'league', 'club'] },
  { id: 'team-messaging', title: 'Team & opponent messaging', description: 'Team chat, direct messages, and opponent match-lobby chat.', planIds: ['starter', 'league', 'club'] },
  { id: 'transfer-market', title: 'Transfer market', description: 'Enable swaps, loans, subs, and open-roster requests.', planIds: ['league', 'club'] },
  { id: 'clubhouse', title: 'League clubhouse', description: 'Locker rooms, press voting, badges, rides, and team tools.', planIds: ['league', 'club'] },
  { id: 'community', title: 'Community', description: 'Enable league and platform-wide community communication.', planIds: ['league', 'club'] },
  { id: 'customization', title: 'Customization studio', description: 'Colors, layouts, branding, and sponsor slots.', planIds: ['starter', 'league', 'club'] },
  ...HOSTING_LAYOUTS.map((layout, index): HostingFeature => ({
    id: `layout-${layout.id}`,
    title: `${layout.name} player page layout`,
    description: `Unlock the ${layout.name} layout for player-facing league pages.`,
    planIds: [
      ...(index < 2 ? ['starter' as const] : []),
      ...(index < 6 ? ['league' as const] : []),
      'club',
    ],
  })),
  { id: 'custom-slug', title: 'Custom event URL slug', description: 'Use a branded event address such as /o/your-league.', planIds: ['club'] },
  { id: 'link-your-league', title: 'Link Your League', description: 'Create a public schedule page with an external league registration and payment link.', planIds: ['club'] },
  { id: 'open-network-sub', title: 'Open Network substitutes', description: 'Allow verified cross-league substitute requests.', planIds: ['league', 'club'] },
];

export const DEFAULT_HOSTING_ADDONS: HostingAddon[] = [
  { id: 'sport-gear', title: 'Sport-specific gear', description: 'Physical gear bundles for hosts and teams.', priceLabel: 'Request a quote' },
  { id: 'custom-url', title: 'Custom URL slug', description: 'A branded event address on eligible plans.', priceLabel: 'Request a quote' },
  { id: 'sponsor-slots', title: 'Sponsor slots', description: 'Additional sponsor placements for host events.', priceLabel: 'Request a quote' },
  { id: 'stat-cards', title: 'Player stat cards', description: 'Shareable, FC-style player performance cards.', priceLabel: 'Request a quote' },
];

export const DEFAULT_LINK_LEAGUE_OFFERING: LinkLeagueOffering = {
  active: false,
  public: false,
  priceCad: 50,
  title: 'Link Your League',
  description: 'Create a public league page with your schedule and send players to your own website to register or pay.',
};

export const DEFAULT_PLATFORM_FEE_ADDON_OFFER = {
  active: false,
  title: 'No Percentage Fee Add-on',
  description: 'Pay a fixed monthly price instead of the platform registration percentage.',
  monthlyPriceCad: 0,
};
