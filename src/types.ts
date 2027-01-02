export type LeagueFormat = '5v5' | '6v6' | '7v7' | '11v11';
export type LeagueDivision = 'Male' | 'Female' | 'Co-Ed' | 'Any';
export type SkillLevel = 'Recreational' | 'Intermediate' | 'Competitive' | 'Premier';
export type PlayerPosition = 'GK' | 'DEF' | 'MID' | 'FWD';
export type MarketMode = 'Swap Transfer' | '4-Game Loan' | 'Both';
export type LeagueStatus = 'DRAFT' | 'TESTING' | 'OPEN' | 'LIVE' | 'COMPLETED';
export type LeagueType = 'League' | 'Tournament';
export type RegistrationAudience = 'free-agents-only' | 'teams-and-free-agents';
export type CompetitionStructure = 'league-only' | 'knockout-only' | 'league-and-knockout';
export type TournamentEventFormat =
  | 'standard'
  | 'pickup-soccer'
  | 'pickup-basketball'
  | 'pickup-volleyball'
  | 'two-team-event';
export type RegistrationStatus = 'Pending Payment' | 'Complete';

export interface BrandConfig {
  siteName: string;
  tagline: string;
  aboutText: string;
  rulesSummary: string;
  waiverDocumentUrl?: string;
  waiverDocumentName?: string;
  primaryColor: string;
  accentColor: string;
  bannerEnabled: boolean;
  bannerText: string;
  bannerAudience?: 'everyone' | 'hosts' | 'players';
  whatAreWeCopy?: Record<string, string>;
  supportEmail?: string;
}

export interface HostingPlan {
  id: 'starter' | 'league' | 'club';
  name: string;
  description: string;
  monthlyPriceCad: number | null;
  perSeasonPriceCad: number | null;
  perEventPriceCad: number | null;
  promoPriceCad?: number | null;
  promoPurchaseTermMonths?: number;
  promoTargetPlanId?: HostingPlan['id'] | null;
  promoTermMonths?: number;
  promoEndsAt?: string | null;
  features: string[];
  featureIds?: string[];
  maxEvents?: number | null;
  maxTeams?: number | null;
  maxPlayers?: number | null;
  platformFee?: string;
  platformFeePercent?: number;
  uiLayouts?: number;
  annualPerk?: string;
  active: boolean;
}

export interface HostingFeature {
  id: string;
  title: string;
  description: string;
  planIds: HostingPlan['id'][];
  standalonePriceCad?: number | null;
}

export interface HostingFeatureSubscription {
  featureId: string;
  leagueId: string;
  userId: string;
  status: 'pending' | 'active' | 'cancelled' | 'past_due';
  stripeCheckoutSessionId?: string;
  stripeSubscriptionId?: string;
  stripeCustomerId?: string;
  currentPeriodEnd?: string;
}

export interface HostingAddon {
  id: string;
  title: string;
  description: string;
  priceLabel: string;
}

export interface HostingPromoCode {
  id: string;
  code: string;
  discountPercent: number;
  monthsGranted: number;
  active: boolean;
  redeemedByUserIds: string[];
  createdAt: string;
  stripeCouponId?: string;
}

export interface HostingConversionEvent {
  id: string;
  type: 'plan_selected' | 'billing_cycle_changed' | 'checkout_started';
  userId?: string;
  anonymousId?: string;
  planId?: HostingPlan['id'];
  billingCycle?: HostingSubscription['billingCycle'];
  createdAt: string;
}

export interface HostingSubscription {
  userId: string;
  planId: HostingPlan['id'];
  billingCycle: 'monthly' | 'season' | 'promo' | 'event';
  billingTermMonths?: number;
  promoPurchaseTermMonths?: number;
  promoSourcePlanId?: HostingPlan['id'];
  status: 'pending' | 'active' | 'past_due' | 'cancelled';
  startsAt?: string;
  stripeCustomerId?: string;
  stripeCheckoutSessionId?: string;
  stripeSubscriptionId?: string;
  stripeSubscriptionScheduleId?: string;
  currentPeriodEnd?: string;
  expiresAt?: string;
  scheduledPlanId?: HostingPlan['id'];
  scheduledPlanAt?: string;
  cancelAtPeriodEnd?: boolean;
  hostPerkIds?: string[];
  hostingPromoCodeId?: string;
}

export interface LinkLeagueOffering {
  active: boolean;
  public: boolean;
  priceCad: number;
  title: string;
  description: string;
}

export interface PlatformFeeAddonOffer {
  active: boolean;
  title: string;
  description: string;
  monthlyPriceCad: number;
}

export interface PlatformFeeAddonSubscription {
  userId: string;
  status: 'pending' | 'active' | 'past_due' | 'cancelled';
  stripeCheckoutSessionId?: string;
  stripeSubscriptionId?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd?: boolean;
  createdAt: string;
}

export interface LeagueLinkSubscription {
  leagueId?: string;
  userId: string;
  status: 'pending' | 'active' | 'cancelled' | 'past_due';
  stripeCheckoutSessionId?: string;
  stripeSubscriptionId?: string;
  stripeCustomerId?: string;
  currentPeriodEnd?: string;
}

export type HostOrganizationType = 'school' | 'business' | 'personal';
export type HostSport = 'soccer' | 'basketball' | 'volleyball';
export type HostDefaultMode = 'league' | 'tournament' | 'pickup';
export type HostingLayoutId =
  | 'classic'
  | 'spotlight'
  | 'compact'
  | 'editorial'
  | 'scoreboard'
  | 'clubhouse'
  | 'minimal'
  | 'neon'
  | 'tournament'
  | 'academy';

export interface LeagueTheme {
  primary: string;
  secondary: string;
  background: string;
  surface: string;
  textAccent: string;
}

export interface HostSetupProfile {
  userId: string;
  setupCode?: string;
  adminName?: string;
  leagueName?: string;
  organizationType?: HostOrganizationType;
  deactivatedAt?: string;
  primarySport?: HostSport;
  defaultMode?: HostDefaultMode;
  schoolName?: string;
  districtName?: string;
  businessName?: string;
  facilityName?: string;
  taxHstNumber?: string;
  organizerHandle?: string;
  city?: string;
  brandName?: string;
  logoUrl?: string;
  stripeAccountId?: string;
  stripeAccountChargesEnabled?: boolean;
  stripeAccountPayoutsEnabled?: boolean;
  stripeAccountConnectedAt?: string;
  stripeConnectState?: string;
  stripeConnectStateExpiresAt?: string;
  setupCompletedAt?: string;
  status?: 'active' | 'paused';
  followUpRequired?: boolean;
  gracePeriodEndsAt?: string;
  lastLoginAt?: string;
  lastActivityAt?: string;
  hostingSafetyAcknowledgedAt?: string;
}

export interface HostPerk {
  id: string;
  userId: string;
  type: 'tier-pass' | 'discount';
  monthsGranted: number;
  discountPercent?: number;
  reason: string;
  createdAt: string;
  startsAt?: string;
  expiresAt?: string;
  revokedAt?: string;
  grantedByUserId?: string;
  revokedByUserId?: string;
  revocationReason?: string;
  stripeCouponId?: string;
  monthsRemaining?: number;
}

export interface Venue {
  id: string;
  city: string;
  region?: string;
  country?: string;
  name: string;
  address: string;
  neighborhood: string;
  indoorOutdoor?: 'Indoor Dome' | 'Outdoor Turf';
  surface: string;
  fields: string[];
  mapsUrl?: string;
}

export interface PrizeTier {
  minTeams: number;
  prizeLabel: string;
  prizeAmount: number;
}

export interface League {
  id: string;
  ownerUserId?: string;
  sport?: HostSport;
  hostOrganizationType?: HostOrganizationType;
  hostOrganizationName?: string;
  visibility?: 'public' | 'private';
  featured?: boolean;
  allowOnCallRegistration?: boolean;
  allowPublicFreeAgentApplications?: boolean;
  allowCrossLeagueSubs?: boolean;
  blockSubRequestsDuringPlayoffs?: boolean;
  inviteCodeHash?: string;
  primaryColor?: string;
  theme?: LeagueTheme;
  layoutId?: HostingLayoutId;
  customSlug?: string;
  externalRegistrationUrl?: string;
  sponsorName?: string;
  sponsorUrl?: string;
  sponsorImageUrl?: string;
  logoUrl?: string;
  bannerUrl?: string;
  name: string;
  city: string;
  region?: string;
  country?: string;
  description?: string;
  rulesSummary?: string;
  managedByBallOut?: boolean;
  unpublishedAt?: string;
  unpublishedReason?: string;
  hostEmail?: string;
  hostSocialUrl?: string;
  leagueType: LeagueType;
  tournamentEventFormat?: TournamentEventFormat;
  registrationAudience?: RegistrationAudience;
  competitionStructure?: CompetitionStructure;
  knockoutTeamCount?: number;
  tournamentEventDates?: string[];
  status: LeagueStatus;
  teamBalanceDueDate?: string;
  venueId: string;
  locationName: string;
  dayOfWeek: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';
  format: LeagueFormat;
  division: LeagueDivision;
  skillLevel: SkillLevel;
  entryFeeTeam: number;
  entryFeeSolo: number;
  maxTeams: number;
  maxPlayers?: number;
  pickupGoalkeeperCap?: number | null;
  pickupOutfieldCap?: number | null;
  rosterMaxCap: number;
  coedMaleCap: number;
  coedFemaleCap: number;
  minPlayersToConfirm?: number;
  autoFlipEnabled: boolean;
  deadlineHoursRemaining?: number;
  gameWeeks: number;
  gamesPerWeek: 1 | 2;
  currentWeek: number;
  totalWeeks: number;
  transferWindowOpenWeek?: number;
  transferDeadlineWeek: number;
  transferExtensionWeeks?: number;
  gameDurationMins: number;
  playoffMinGames: number;
  rosterLocked: boolean;
  isPlayoffsActive: boolean;
  requireAdminTransferSignOff: boolean;
  customPrizeText: string;
  dynamicPrizeScaling: boolean;
  prizeTiers: PrizeTier[];
  imageUrl: string;
  startDate: string;
  matchTimeWindow: string;
}

export interface TeamStandbyEntry {
  id: string;
  name: string;
  email: string;
  dateOfBirth: string;
  gender: 'Male' | 'Female';
  position: PlayerPosition;
  createdAt: string;
  registrationPaidAmount?: number;
  registrationCheckoutSessionId?: string;
  registrationPaymentIntentId?: string;
  paymentVerified?: boolean;
  paidAt?: string;
  waiverSignedAt?: string;
  waiverSignatureName?: string;
}

export interface Team {
  id: string;
  leagueId: string;
  name: string;
  tag?: string;
  captainId: string;
  captainName: string;
  viceCaptainId?: string;
  kitColor: string;
  kitColorName?: string;
  awayKitColor?: string;
  awayKitColorName?: string;
  badgeStyle?: 'Shield' | 'Circle' | 'Diamond' | 'Hexagon';
  badgeUrl?: string;
  bio?: string;
  rosterLimit: number;
  rosterRevision?: number;
  rosterChemistrySince?: string;
  leagueCreditBalance?: number;
  captainContribution?: number;
  seasonObjectiveTitle?: string;
  seasonObjectiveDescription?: string;
  objectiveUpdatedForTransferWeek?: number;
  customMaleCap?: number;
  customFemaleCap?: number;
  autoFlippedCoEd?: boolean;
  lineupPositions?: Record<string, string>;
  standbyWaitlist?: TeamStandbyEntry[];
  splitPayCode: string;
  splitTargetPlayers: number;
  totalFee: number;
  amountPaid: number;
  paymentMode: 'full' | 'split';
  isConfirmed?: boolean;
  seasonFeeSettled?: boolean;
  captainAccountId?: string;
  captainSetupSessionId?: string;
  captainRegistrationSessionId?: string;
  registrationPaymentsRequireStripe?: boolean;
  balanceCheckoutSessionId?: string;
  balanceCheckoutAmountCents?: number;
  balanceCheckoutPaymentIntentId?: string;
  lastBalanceCollectionAttemptDate?: string;
  stripeCustomerId?: string;
  stripePaymentMethodId?: string;
  captainPaymentIntentId?: string;
  captainRefundedAmount?: number;
  registrationStatus?: RegistrationStatus;
  registrationUnavailable?: boolean;
  registrationCancelledAt?: string;
  registrationCompletedAt?: string;
  lastReminderAt?: string;
  lastLifelineRequestAt?: string;
  teamMarketListing?: TeamMarketListing | null;
}

export interface TeamMarketListing {
  positionNeeded: PlayerPosition;
  listedAt: string;
}

export interface MarketListing {
  mode: MarketMode;
  preferredPosition: PlayerPosition;
  availabilityNotes: string;
  listedAt: string;
}

export interface Player {
  id: string;
  name: string;
  email: string;
  dateOfBirth?: string;
  teamId: string;
  leagueId: string;
  position: PlayerPosition;
  gender?: 'Female' | 'Male' | 'Non-Binary';
  jerseyNumber?: number;
  isViceCaptain?: boolean;
  isFreeAgent?: boolean;
  skillRating: string;
  isCaptain: boolean;
  gamesPlayed: number;
  goals: number;
  assists: number;
  cleanSheets?: number;
  wins?: number;
  yellowCards: number;
  redCards: number;
  suspendedNextMatch?: boolean;
  foulsCommitted?: number;
  technicals?: number;
  motmAwards?: number;
  isTeamDriver?: boolean;
  availableToSub?: boolean;
  joinedTeamAt: string;
  lastMarketActionAt: string;
  marketListing: MarketListing | null;
  loansUsedThisSeason: number;
  activeLoanId: string | null;
  waiverSigned: boolean;
  waiverSignedAt?: string;
  waiverSignatureName?: string;
  safetyAcknowledgedAt?: string;
  safetyAcknowledgementVersion?: string;
  registrationPaidAmount?: number;
  paidByPlayerId?: string;
  registrationCheckoutSessionId?: string;
  registrationPaymentIntentId?: string;
  registrationStatus?: RegistrationStatus;
  registrationCancelledAt?: string;
  registrationCompletedAt?: string;
  onCallPartner?: OnCallPartnerProfile;
}

export interface OnCallPartnerProfile {
  partnerName: string;
  partnerEmail: string;
  partnerPhone?: string;
  rotationMode: 'alternate-games' | 'alternate-weeks' | 'flexible';
  scheduleNotes?: string;
  status?: 'Active' | 'Inactive';
  inactiveRole?: 'primary' | 'partner';
  inactiveAt?: string;
  inactiveReason?: string;
  hostAlertedAt?: string;
  remainingPartnerAlertedAt?: string;
  rotationHistory?: OnCallRotationHistoryEntry[];
  primarySharePaid?: number;
  partnerSharePaid?: number;
  primaryPaymentStatus?: 'Pending' | 'Paid';
  partnerPaymentStatus?: 'Pending' | 'Paid';
  partnerInviteToken?: string;
  partnerCheckoutSessionId?: string;
  partnerPaymentIntentId?: string;
  matchAssignments?: Record<string, 'primary' | 'partner' | 'both'>;
  bothCoverageOriginalAssignments?: Record<string, 'primary' | 'partner'>;
  swapRequests?: OnCallSwapRequest[];
  primaryAvailableForHandoff?: boolean;
  partnerAvailableForHandoff?: boolean;
  primaryUnavailableMatchIds?: string[];
  partnerUnavailableMatchIds?: string[];
  makeupMatchIds?: string[];
  primaryMakeupMatchIds?: string[];
  partnerMakeupMatchIds?: string[];
  handoffs?: OnCallHandoff[];
}

export interface OnCallSwapRequest {
  id: string;
  requestedBy: 'primary' | 'partner';
  requestedMatchId: string;
  offeredMatchId: string;
  status: 'Pending' | 'Accepted' | 'Rejected';
  createdAt: string;
  respondedAt?: string;
}

export interface OnCallRotationHistoryEntry {
  id: string;
  type: 'Swap Requested' | 'Swap Approved' | 'Swap Declined' | 'Makeup Earned' | 'Makeup Used' | 'Handoff' | 'Partner Inactive';
  message: string;
  actorRole?: 'primary' | 'partner' | 'host';
  affectedRole?: 'primary' | 'partner';
  matchId?: string;
  createdAt: string;
}

export interface OnCallHandoff {
  id: string;
  unavailableRole: 'primary' | 'partner';
  coveringRole: 'primary' | 'partner';
  missedMatchId: string;
  nextAssignedMatchId?: string;
  createdAt: string;
}

export interface MatchEvent {
  id: string;
  playerId: string;
  playerName: string;
  teamId: string;
  type: 'Goal' | 'Yellow' | 'Red' | 'Foul' | 'Technical';
  minute?: number;
}

export interface MatchScoreProposal {
  homeScore: number;
  awayScore: number;
  teamId: string;
  playerId: string;
  playerName: string;
  submittedAt: string;
}

export interface Match {
  id: string;
  leagueId: string;
  week: number;
  stage:
    | 'Regular'
    | 'Group'
    | 'Preliminary'
    | 'RoundOf128'
    | 'RoundOf64'
    | 'RoundOf32'
    | 'RoundOf16'
    | 'Quarterfinal'
    | 'Semifinal'
    | 'Final';
  bracketSlot?: string;
  winnerAdvancesToMatchId?: string;
  winnerAdvancesToSide?: 'home' | 'away';
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  fieldNumber: string;
  scheduledDate: string;
  scheduledTime: string;
  firstHalfMins?: number;
  halftimeMins?: number;
  secondHalfMins?: number;
  endTime?: string;
  status: 'Scheduled' | 'Final';
  scheduleAlertStatus?: 'Cancelled' | 'Delayed';
  scheduleAlertMessage?: string;
  scheduleAlertUpdatedAt?: string;
  homeScore: number | null;
  awayScore: number | null;
  scoreProposal?: MatchScoreProposal;
  events: MatchEvent[];
  loanAppearancePlayerIds: string[];
  playedPlayerIds?: string[];
  teamPlayedPlayerIds?: Record<string, string[]>;
  rosterRevisionSnapshot?: Record<string, number>;
  hypeCount?: number;
  hypeUpdatedAt?: string;
  matchOfNight?: boolean;
}

export interface TeamRosterOpening {
  id: string;
  leagueId: string;
  teamId: string;
  teamName: string;
  position: PlayerPosition;
  gender: 'Male' | 'Female';
  fee: number;
  playersNeeded?: number;
  playersJoined?: number;
  filledPlayerIds?: string[];
  gamesRemaining: number;
  status: 'Open' | 'Filled' | 'Closed';
  createdAt: string;
  filledByPlayerId?: string;
  replacementPlayerId?: string;
  feeHandling?: 'remaining-balance' | 'free';
}

export interface MatchPressConference {
  matchId: string;
  teamId: string;
  teamName: string;
  captainId: string;
  captainName: string;
  statement: string;
  createdAt: string;
}

export interface MatchReaction {
  matchId: string;
  teamId: string;
  playerId: string;
  playerName: string;
  emoji: '👍' | '👎' | '🔥' | '👏' | '💪' | '😮' | '❤️';
  createdAt: string;
}

export interface TeamAchievement {
  id: string;
  leagueId: string;
  teamId: string;
  matchId?: string;
  title: string;
  description: string;
  points: number;
  badge: string;
  createdAt: string;
}

export interface LoanGameLog {
  matchId: string;
  playerId: string;
  playerName: string;
  date: string;
}

export interface TransferOrLoanRequest {
  id: string;
  kind: 'swap' | 'loan';
  leagueId: string;
  status: 'Pending' | 'Active' | 'Completed' | 'Rejected' | 'Cancelled';
  createdAt: string;
  completedAt?: string;
  initiatedByPlayerId: string;
  initiatedByName: string;
  isStrugglingTeamLifeline: boolean;
  note?: string;
  fromTeamId?: string;
  toTeamId?: string;
  offeredPlayerId?: string;
  requestedPlayerId?: string;
  swapApprovals?: {
    requestingCaptain: boolean;
    targetCaptain: boolean;
    offeredPlayer: boolean;
    requestedPlayer: boolean;
    admin: boolean;
  };
  borrowingTeamId?: string;
  lendingTeamId?: string;
  loanMode?: 'single' | 'rotating';
  loanPlayerIds?: string[];
  gamesTotal?: number;
  gamesRemaining?: number;
  gameLogs?: LoanGameLog[];
  loanApprovals?: {
    borrowingCaptain: boolean;
    lendingCaptain: boolean;
    playersAccepted: Record<string, boolean>;
    admin: boolean;
  };
}

export interface DoneDeal {
  id: string;
  leagueId: string;
  kind: 'swap' | 'loan' | 'loan_return' | 'free_agent' | 'sub';
  summary: string;
  details: string;
  timestamp: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: 'Founder / Super Admin' | 'COO' | 'League Manager' | 'Referee / Scorekeeper' | 'Worker / Field Staff';
  permissions: string[];
  inviteCode: string;
  status: 'Active' | 'Invited';
  createdAt: string;
}

export interface Partner {
  id: string;
  name: string;
  category: 'Turf Venue' | 'Local Sponsor' | 'Equipment & Apparel' | 'Media Partner';
  tagline: string;
  promoUrl: string;
  contactEmail?: string;
  status: 'Approved' | 'Pending';
}

export interface SponsorQuestion {
  id: string;
  prompt: string;
}

export interface SponsorAnswer {
  questionId: string;
  answer: string;
  updatedAt: string;
}

export interface SponsorProfile {
  id: string;
  name: string;
  description: string;
  websiteUrl?: string;
  logoUrl?: string;
  status: 'active' | 'inactive';
  accessCodeHash?: string;
  answers: SponsorAnswer[];
}

export interface PromoCode {
  id: string;
  code: string;
  discountAmount?: number;
  discountPercent?: number;
  description: string;
  active: boolean;
  uses: number;
}

export interface WaitlistEntry {
  id: string;
  leagueId: string;
  name: string;
  email: string;
  entryType: 'Team Captain' | 'Solo Player';
  kind?: 'interest' | 'capacity';
  status?: 'waiting' | 'notified' | 'registered';
  position?: PlayerPosition;
  notifiedAt?: string;
  createdAt: string;
  notifiedEvents?: string[];
}

export interface RideChatMessage {
  id: string;
  senderName: string;
  text: string;
  timestamp: string;
}

export interface RideRequest {
  id: string;
  leagueId: string;
  venueName: string;
  matchDate: string;
  matchTime: string;
  riderPlayerId: string;
  riderName: string;
  riderPhone?: string;
  riderTeamName: string;
  landmarkType: 'Gas Station' | 'Subway / GO Station' | 'Bus Stop' | 'Plaza / Tim Hortons';
  landmarkName: string;
  detourEstimate: string;
  status: 'Open' | 'Accepted' | 'On My Way' | 'At Pickup Spot' | 'Picked Up';
  driverPlayerId?: string;
  driverName?: string;
  driverPhone?: string;
  seatsAvailable?: number;
  costOption?: 'Free Lift' | 'Split Gas ($5)';
  messages: RideChatMessage[];
  createdAt: string;
}

export interface TeamChatMessage {
  id: string;
  teamId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: string;
  replies?: {
    id: string;
    senderId: string;
    senderName: string;
    text: string;
    timestamp: string;
  }[];
}

export interface DirectMessage {
  id: string;
  fromPlayerId: string;
  fromName: string;
  toPlayerId: string;
  toName: string;
  text: string;
  timestamp: string;
  replyToMessageId?: string;
}

export type SupportTicketCategory =
  | 'schedules'
  | 'scores'
  | 'rosters'
  | 'payments'
  | 'conduct'
  | 'other';

export interface SupportTicket {
  id: string;
  leagueId: string;
  createdByUserId: string;
  createdByEmail: string;
  createdByName: string;
  category: SupportTicketCategory;
  subject: string;
  status: 'open' | 'resolved';
  escalatedToPlatform: boolean;
  createdAt: string;
  updatedAt: string;
  messages: {
    id: string;
    authorUserId: string;
    authorName: string;
    authorRole: 'player' | 'host-admin' | 'admin';
    text: string;
    createdAt: string;
  }[];
}

export interface MatchRsvp {
  matchId: string;
  teamId: string;
  playerId: string;
  playerName: string;
  status: 'IN' | 'OUT' | 'MAYBE';
}

export interface TeamPoll {
  id: string;
  teamId: string;
  leagueId?: string;
  week?: number;
  question: string;
  createdByName: string;
  options: { id: string; label: string; voterIds: string[] }[];
  createdAt: string;
}

export interface LeagueNewsPost {
  id: string;
  leagueId: string;
  isGlobal?: boolean;
  sport?: HostSport;
  week: number;
  teamId: string;
  teamName: string;
  authorPlayerId: string;
  authorName: string;
  kind: 'message' | 'poll';
  text: string;
  imageUrl?: string;
  options?: { id: string; label: string; voterIds: string[] }[];
  comments: { id: string; playerId: string; playerName: string; text: string; createdAt: string }[];
  reactions: { emoji: string; playerIds: string[] }[];
  createdAt: string;
}

export interface CommunityFollow {
  userId: string;
  leagueId: string;
  followedAt: string;
  lastNotifiedAt: string;
}

export interface OpponentChatMessage {
  id: string;
  matchId: string;
  senderPlayerId: string;
  senderName: string;
  teamName: string;
  text: string;
  replyToMessageId?: string;
  reported?: boolean;
  timestamp: string;
}

export interface SubRequest {
  id: string;
  leagueId: string;
  matchId: string;
  teamId: string;
  teamName: string;
  matchDate: string;
  matchTime: string;
  fieldLocation: string;
  city?: string;
  venue?: string;
  division?: LeagueDivision;
  positionNeeded: PlayerPosition | 'ANY';
  visibility?: 'league-only' | 'open-network';
  skillLevel: SkillLevel;
  subFee: string;
  status: 'Open' | 'Claimed' | 'Filled';
  applications?: SubRequestApplication[];
  claimedByPlayerId?: string;
  claimedByName?: string;
  claimedByPosition?: PlayerPosition;
  claimedByAccountHash?: string;
  filledAt?: string;
  filledByUserId?: string;
  myApplicationStatus?: SubRequestApplication['status'];
  matchdayPassAvailable?: boolean;
  isCaptain?: boolean;
  createdAt: string;
}

export interface SubBoardEntry extends SubRequest {
  leagueName: string;
}

export interface PublicRosterOpening {
  opening: Omit<TeamRosterOpening, 'replacementPlayerId'>;
  league: Pick<League, 'id' | 'name' | 'city' | 'region' | 'division' | 'visibility'>;
}

export interface SubRequestApplication {
  playerId: string;
  playerName: string;
  status: 'Pending' | 'Accepted' | 'Declined';
  accountHash?: string;
  crossLeague?: boolean;
  createdAt: string;
}

export interface MotmVote {
  matchId: string;
  teamId: string;
  voterPlayerId: string;
  nomineePlayerId: string;
}

export interface ChampionsCupMatch {
  id: string;
  round: 'Quarterfinal' | 'Semifinal' | 'Final';
  bracketSlot: string;
  homeSeed: number | null;
  awaySeed: number | null;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  homeDivisionLabel: string;
  awayDivisionLabel: string;
  fieldNumber: string;
  scheduledDate: string;
  scheduledTime: string;
  status: 'Scheduled' | 'Final';
  homeScore: number | null;
  awayScore: number | null;
}

export interface ChampionsCupConfig {
  id: string;
  name: string;
  seasonLabel: string;
  enabled: boolean;
  linkedLeagueIds: string[];
  bonusPrizeText: string;
  minFemaleOnField: number;
  enforceGenderRatio: boolean;
  lockRostersToRegularSeason: boolean;
  minRegularSeasonGames: number;
  matches: ChampionsCupMatch[];
}

export interface StandingRow {
  teamId: string;
  teamName: string;
  kitColor: string;
  rank: number;
  gp: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  gd: number;
  pts: number;
  isStrugglingLifeline: boolean;
  isPlayoffSpot: boolean;
}

export interface TeamInvite {
  id: string;
  teamId: string;
  teamName: string;
  leagueId: string;
  leagueName: string;
  invitedPlayerId?: string;
  invitedByPlayerId?: string;
  invitedByName?: string;
  invitedName: string;
  invitedEmail?: string;
  invitedDateOfBirth?: string;
  invitedGender: 'Male' | 'Female';
  position: PlayerPosition;
  isPaidInFullFreeJoin: boolean;
  status: 'Pending' | 'Payment Pending' | 'Accepted' | 'Declined';
  createdAt: string;
  source?: 'program-registration' | 'clubhouse' | 'open-roster' | 'open-roster-application';
  rosterOpeningId?: string;
  applicantPlayerId?: string;
  waiverSignatureName?: string;
  waiverSignedAt?: string;
  feeDue?: number;
  checkoutSessionId?: string;
  paymentIntentId?: string;
  emailSentAt?: string;
}

export interface FreeAgentFriendInvite {
  id: string;
  leagueId: string;
  leagueName: string;
  inviterPlayerId: string;
  inviterName: string;
  inviterTeamId: string;
  friendName: string;
  friendEmail?: string;
  friendGender: 'Male' | 'Female';
  friendPosition: PlayerPosition;
  selfFee: number;
  friendFee: number;
  totalIfAccepted: number;
  status: 'Pending' | 'Accepted' | 'Declined';
  createdAt: string;
  acceptedAt?: string;
  checkoutSessionId?: string;
  paymentIntentId?: string;
}

export interface LeagueDatabase {
  brand: BrandConfig;
  hostingPlans: HostingPlan[];
  hostingFeatures?: HostingFeature[];
  hostingFeatureSubscriptions?: HostingFeatureSubscription[];
  hostingAddons?: HostingAddon[];
  hostingPromoCodes?: HostingPromoCode[];
  hostingConversionEvents?: HostingConversionEvent[];
  hostingSubscriptions: HostingSubscription[];
  linkLeagueOffering?: LinkLeagueOffering;
  leagueLinkSubscriptions?: LeagueLinkSubscription[];
  platformFeeAddonOffer?: PlatformFeeAddonOffer;
  platformFeeAddonSubscriptions?: PlatformFeeAddonSubscription[];
  hostProfiles: HostSetupProfile[];
  hostPerks: HostPerk[];
  superAdminAuditLog?: SuperAdminAuditEntry[];
  cities: string[];
  venues: Venue[];
  leagues: League[];
  teams: Team[];
  players: Player[];
  matches: Match[];
  transfers: TransferOrLoanRequest[];
  doneDeals: DoneDeal[];
  staff: StaffMember[];
  partners: Partner[];
  sponsors?: SponsorProfile[];
  sponsorQuestions?: SponsorQuestion[];
  promoCodes: PromoCode[];
  waitlist: WaitlistEntry[];
  rides: RideRequest[];
  teamMessages: TeamChatMessage[];
  directMessages: DirectMessage[];
  supportTickets?: SupportTicket[];
  rsvps: MatchRsvp[];
  polls: TeamPoll[];
  newsPosts: LeagueNewsPost[];
  communityFollows?: CommunityFollow[];
  opponentMessages: OpponentChatMessage[];
  mutedPlayerIds: string[];
  subRequests: SubRequest[];
  motmVotes: MotmVote[];
  championsCup: ChampionsCupConfig;
  teamInvites: TeamInvite[];
  freeAgentInvites: FreeAgentFriendInvite[];
  rosterOpenings?: TeamRosterOpening[];
  pressConferences?: MatchPressConference[];
  matchReactions?: MatchReaction[];
  teamAchievements?: TeamAchievement[];
  schemaVersion?: number;
  stripeProcessedEventIds?: string[];
  communityRetentionDays?: 0 | 7 | 14;
  communityPostingMode?: 'everyone' | 'admin-only';
}

export interface SuperAdminAuditEntry {
  id: string;
  adminUserId: string;
  adminEmail: string;
  action: string;
  target: string;
  createdAt: string;
}
