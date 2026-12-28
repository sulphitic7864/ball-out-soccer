import React, { useState, useEffect } from 'react';
import { X, Check, Copy, Users, UserPlus, Link2, BookmarkCheck, ShieldAlert, MapPin, Clock } from 'lucide-react';
import { SignInButton, useAppAuth } from '../auth/AuthProvider.tsx';
import type {
  FreeAgentFriendInvite,
  League,
  LeagueDatabase,
  OnCallPartnerProfile,
  PlayerPosition,
  Team,
} from '../types.ts';
import {
  checkDivisionGenderEligibility,
  computeDynamicPrizeDisplay,
  evaluateTeamRosterAddition,
  isPickupTournamentFormat,
} from '../utils/leagueHelpers.ts';
import { parseCsvRows } from '../utils/csvHelpers.ts';

interface RegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  db: LeagueDatabase;
  initialLeagueId?: string;
  initialMode?: 'team' | 'split' | 'solo' | 'on-call' | 'waitlist';
  initialSplitCode?: string;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onGoToClubhouse: (teamId: string) => void;
  onGoToHub: (leagueId: string) => void;
  onGoToOverview: (leagueId: string) => void;
}

function formatMoney(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(2);
}

interface RosterInviteDraft {
  name: string;
  email: string;
  dateOfBirth: string;
  gender: 'Female' | 'Male';
  position: PlayerPosition;
}

const latestAdultBirthDate = () => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - 18);
  return date.toISOString().slice(0, 10);
};

export const RegistrationModal: React.FC<RegistrationModalProps> = ({
  isOpen,
  onClose,
  db,
  initialLeagueId,
  initialMode = 'team',
  initialSplitCode = '',
  onDatabaseUpdate,
  onGoToClubhouse,
  onGoToHub,
  onGoToOverview,
}) => {
  const auth = useAppAuth();
  const [mode, setMode] = useState<'team' | 'split' | 'solo' | 'on-call' | 'waitlist'>(initialMode);
  const [registrationStep, setRegistrationStep] = useState(0);
  const [leagueId, setLeagueId] = useState<string>(initialLeagueId || db.leagues[0]?.id || '');

  const [teamName, setTeamName] = useState('');
  const [captainName, setCaptainName] = useState('');
  const [captainEmail, setCaptainEmail] = useState('');
  const [captainDateOfBirth, setCaptainDateOfBirth] = useState('');
  const [kitColor, setKitColor] = useState('#10B981');
  const [paymentMode, setPaymentMode] = useState<'full' | 'split'>('split');
  const [splitTargetPlayers, setSplitTargetPlayers] = useState(10);
  const [teamInviteDrafts, setTeamInviteDrafts] = useState<RosterInviteDraft[]>([]);
  const [teamRosterCsv, setTeamRosterCsv] = useState<File | null>(null);
  const [promoCode, setPromoCode] = useState('');

  const [splitCode, setSplitCode] = useState(initialSplitCode);
  const [playerName, setPlayerName] = useState('');
  const [playerEmail, setPlayerEmail] = useState('');
  const [playerDateOfBirth, setPlayerDateOfBirth] = useState('');
  const [position, setPosition] = useState<PlayerPosition>('MID');
  const [playerGender, setPlayerGender] = useState<'Female' | 'Male'>('Female');
  const [inviteFriend, setInviteFriend] = useState(false);
  const [friendName, setFriendName] = useState('');
  const [friendEmail, setFriendEmail] = useState('');
  const [friendGender, setFriendGender] = useState<'Female' | 'Male'>('Male');
  const [friendPosition, setFriendPosition] = useState<PlayerPosition>('MID');
  const [onCallPartnerName, setOnCallPartnerName] = useState('');
  const [onCallPartnerEmail, setOnCallPartnerEmail] = useState('');
  const [onCallPartnerPhone, setOnCallPartnerPhone] = useState('');
  const [onCallRotationMode, setOnCallRotationMode] =
    useState<OnCallPartnerProfile['rotationMode']>('alternate-games');
  const [onCallScheduleNotes, setOnCallScheduleNotes] = useState('');
  const [waitlistType, setWaitlistType] = useState<'Team Captain' | 'Solo Player'>('Team Captain');

  const [waiverChecked, setWaiverChecked] = useState(false);
  const [waiverSignature, setWaiverSignature] = useState('');
  const [safetyAcknowledged, setSafetyAcknowledged] = useState(false);
  const [paymentAuthorized, setPaymentAuthorized] = useState(false);
  const [standbyPaymentAuthorized, setStandbyPaymentAuthorized] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [standbyRecommendedTeamId, setStandbyRecommendedTeamId] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<{
    title: string;
    subtitle: string;
    teamId?: string;
    playerId?: string;
    splitCode?: string;
    registrationStatus?: 'Pending Payment' | 'Complete';
    teamRegistrationStatus?: 'Pending Payment' | 'Complete';
    teamConfirmed?: boolean;
    pendingAmount?: number;
    friendInvite?: FreeAgentFriendInvite;
    requiresPaymentCheckout?: boolean;
    checkoutUrl?: string;
    partnerCheckoutUrl?: string;
    partnerInviteDeliveryError?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setRegistrationStep(0);
      if (initialLeagueId) setLeagueId(initialLeagueId);
      if (initialSplitCode) setSplitCode(initialSplitCode);
      setError('');
      setPaymentAuthorized(false);
      setSafetyAcknowledged(false);
      setStandbyPaymentAuthorized(false);
      setStandbyRecommendedTeamId(null);
      setSuccessResult(null);
      setTeamInviteDrafts([]);
      setTeamRosterCsv(null);
      setCaptainDateOfBirth('');
      setPlayerDateOfBirth('');
      setOnCallPartnerName('');
      setOnCallPartnerEmail('');
      setOnCallPartnerPhone('');
      setOnCallRotationMode('alternate-games');
      setOnCallScheduleNotes('');
      setInviteFriend(false);
      setFriendName('');
      setFriendEmail('');
    }
  }, [isOpen, initialLeagueId, initialMode, initialSplitCode]);

  useEffect(() => {
    if (!isOpen) return;
    const bodyOverflow = document.body.style.overflow;
    const rootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = rootOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !initialLeagueId && !leagueId && db.leagues[0]) {
      setLeagueId(db.leagues[0].id);
    }
  }, [db.leagues, initialLeagueId, isOpen, leagueId]);

  useEffect(() => {
    if (auth.isSignedIn && auth.email) setCaptainEmail(auth.email);
  }, [auth.email, auth.isSignedIn]);

  useEffect(() => {
    if (auth.isSignedIn && auth.email) setPlayerEmail(auth.email);
  }, [auth.email, auth.isSignedIn]);

  const selectedLeague: League | undefined = db.leagues.find((l) => l.id === leagueId);
  useEffect(() => {
    if (!selectedLeague) return;
    const minPlayers = Math.max(1, selectedLeague.minPlayersToConfirm || 1);
    const maxPlayers = Math.max(minPlayers, selectedLeague.rosterMaxCap || 11);
    setSplitTargetPlayers((current) => Math.min(maxPlayers, Math.max(minPlayers, current)));
  }, [selectedLeague?.id, selectedLeague?.minPlayersToConfirm, selectedLeague?.rosterMaxCap]);

  useEffect(() => {
    if (isPickupTournamentFormat(selectedLeague?.tournamentEventFormat)) {
      setWaitlistType('Solo Player');
    }
    if (selectedLeague?.registrationAudience === 'free-agents-only') {
      setWaitlistType('Solo Player');
      if (mode === 'team') {
        setMode('solo');
        setRegistrationStep(0);
        setError('');
      }
    }
    if (selectedLeague?.allowOnCallRegistration === false && mode === 'on-call') {
      setMode('solo');
      setRegistrationStep(0);
      setError('');
    }
  }, [selectedLeague?.id, selectedLeague?.registrationAudience, selectedLeague?.allowOnCallRegistration, mode]);

  if (!isOpen) return null;

  const matchedSplitTeam: Team | undefined = db.teams.find(
    (t) => t.splitPayCode.toLowerCase() === splitCode.trim().toLowerCase()
  );
  const splitLeague: League | undefined = matchedSplitTeam
    ? db.leagues.find((l) => l.id === matchedSplitTeam.leagueId)
    : undefined;
  const registrationModes = [
    ...(selectedLeague?.registrationAudience === 'free-agents-only'
      ? []
      : [{ id: 'team' as const, label: 'Create Full Team', icon: <Users className="h-3.5 w-3.5" /> }]),
    ...(selectedLeague?.registrationAudience === 'free-agents-only' ||
    splitLeague?.registrationAudience === 'free-agents-only'
      ? []
      : [{ id: 'split' as const, label: 'Join Existing Team', icon: <Link2 className="h-3.5 w-3.5" /> }]),
    { id: 'solo' as const, label: 'Solo Agent', icon: <UserPlus className="h-3.5 w-3.5" /> },
    ...(selectedLeague?.allowOnCallRegistration === false
      ? []
      : [{
          id: 'on-call' as const,
          label: 'On-Call Partner',
          icon: <Clock className="h-3.5 w-3.5" />,
        }]),
    { id: 'waitlist' as const, label: 'Early-Bird List', icon: <BookmarkCheck className="h-3.5 w-3.5" /> },
  ];
  const isSoloFlow = mode === 'solo' || mode === 'on-call';
  const standbyFee = splitLeague?.entryFeeSolo ?? selectedLeague?.entryFeeSolo ?? 250;
  const activeTargetLeague = mode === 'split' ? splitLeague : selectedLeague;
  const activeVenue = activeTargetLeague
    ? db.venues.find((v) => v.id === activeTargetLeague.venueId)
    : undefined;
  const activeVenueFields =
    activeVenue?.fields && activeVenue.fields.length > 0 ? activeVenue.fields : ['Turf 1'];

  const genderEligibility = activeTargetLeague
    ? checkDivisionGenderEligibility(activeTargetLeague.division, playerGender)
    : { allowed: true, reason: '' };

  const splitRosterPlayers = matchedSplitTeam
    ? db.players.filter((p) => p.teamId === matchedSplitTeam.id)
    : [];
  const splitEvaluation =
    matchedSplitTeam && splitLeague
      ? evaluateTeamRosterAddition(matchedSplitTeam, splitLeague, splitRosterPlayers, playerGender)
      : null;

  const matchedPromo = db.promoCodes.find(
    (p) => p.active && p.code.toLowerCase() === promoCode.trim().toLowerCase()
  );
  const promoDiscountAmount = selectedLeague && matchedPromo
    ? matchedPromo.discountPercent !== undefined
      ? Math.round(selectedLeague.entryFeeTeam * matchedPromo.discountPercent) / 100
      : matchedPromo.discountAmount || 0
    : 0;
  const effectiveTeamFee = selectedLeague
    ? Math.max(0, selectedLeague.entryFeeTeam - promoDiscountAmount)
    : 2500;
  const maxTeamInviteCount = selectedLeague
    ? Math.max(
        0,
        Math.min(
          selectedLeague.rosterMaxCap || 11,
          Math.max(selectedLeague.minPlayersToConfirm || 1, splitTargetPlayers)
        ) - 1
      )
    : 0;

  const handleJoinTeamStandby = async () => {
    if (!matchedSplitTeam) return;
    setError('');
    if (!playerName.trim() || !playerEmail.trim() || !playerEmail.includes('@')) {
      setError('Enter your name and a valid email before joining standby.');
      return;
    }
    if (!playerDateOfBirth || playerDateOfBirth > latestAdultBirthDate()) {
      setError('Participants must be 18 or older. Enter a valid date of birth.');
      return;
    }
    if (!waiverChecked || !waiverSignature.trim()) {
      setError('Sign the waiver before joining the Team Standby Waitlist.');
      return;
    }
    if (standbyFee > 0 && !standbyPaymentAuthorized) {
      setError(`Authorize the $${formatMoney(standbyFee)} standby fee before joining.`);
      return;
    }
    setSubmitting(true);
    try {
      if (!auth.configured || !auth.isSignedIn || !auth.emailVerified) {
        throw new Error('Sign in before joining standby.');
      }
      const token = await auth.getToken();
      if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
      const res = await fetch(`/api/teams/${matchedSplitTeam.id}/waitlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: playerName || 'Standby Player',
          email: playerEmail || 'standby@pitchpot.io',
          dateOfBirth: playerDateOfBirth,
          gender: playerGender,
          position,
          waiverSigned: waiverChecked,
          waiverSignatureName: waiverSignature,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Standby signup failed');
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
        return;
      }
      onDatabaseUpdate(data.db || data);
      setSuccessResult({
        title: `Added to ${matchedSplitTeam.name} Standby Waitlist`,
        subtitle:
          standbyFee > 0
            ? `Your standby fee is paid. You will be automatically promoted when a matching spot opens.`
            : 'No payment was due. You will be automatically promoted when a matching spot opens.',
        teamId: matchedSplitTeam.id,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Waitlist error');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingSplitPlayerFees = matchedSplitTeam
    ? db.players
        .filter(
          (player) =>
            player.teamId === matchedSplitTeam.id &&
            player.registrationStatus === 'Pending Payment'
        )
        .reduce((total, player) => {
          const expectedShare =
            matchedSplitTeam.paymentMode === 'full' && player.isCaptain
              ? matchedSplitTeam.totalFee
              : matchedSplitTeam.totalFee / Math.max(1, matchedSplitTeam.splitTargetPlayers);
          return total + Math.max(0, expectedShare - (player.registrationPaidAmount || 0));
        }, 0)
    : 0;
  const pendingSplitInviteFees = matchedSplitTeam
    ? db.teamInvites
        .filter(
          (invite) =>
            invite.teamId === matchedSplitTeam.id &&
            invite.source === 'program-registration' &&
            (invite.status === 'Pending' || invite.status === 'Payment Pending')
        )
        .reduce((total, invite) => total + Math.max(0, invite.feeDue || 0), 0)
    : 0;
  const unallocatedSplitFee = matchedSplitTeam
    ? Math.max(
        0,
        matchedSplitTeam.totalFee -
          matchedSplitTeam.amountPaid -
          pendingSplitPlayerFees -
          pendingSplitInviteFees
      )
    : 0;
  const checkoutAmountDue =
    mode === 'team'
      ? paymentMode === 'full'
        ? effectiveTeamFee
        : Math.min(
            effectiveTeamFee,
            Math.round((effectiveTeamFee / Math.max(1, splitTargetPlayers)) * 100) / 100
          )
      : mode === 'split'
      ? matchedSplitTeam
        ? matchedSplitTeam.amountPaid >= matchedSplitTeam.totalFee
          ? 0
          : Math.min(
              unallocatedSplitFee,
              Math.round((matchedSplitTeam.totalFee / Math.max(1, matchedSplitTeam.splitTargetPlayers)) * 100) /
                100
            )
        : 0
      : isSoloFlow
      ? mode === 'on-call'
        ? (selectedLeague?.entryFeeSolo ?? 250) / 2
        : selectedLeague?.entryFeeSolo ?? 250
      : 0;
  const standbyRegistration =
    mode === 'split' &&
    (Boolean(splitEvaluation?.standbyRecommended) || standbyRecommendedTeamId === matchedSplitTeam?.id);

  const importCaptainRosterCsv = async (file: File) => {
    setError('');
    try {
      const rows = parseCsvRows(await file.text());
      if (rows.length < 2) throw new Error('Add a header row and at least one player to the CSV.');
      const header = rows[0].map((cell, index) =>
        (index === 0 ? cell.replace(/^\uFEFF/, '') : cell).trim().toLowerCase()
      );
      const requiredHeaders = ['name', 'email', 'dateofbirth', 'gender', 'position'];
      const columns = requiredHeaders.map((name) => header.indexOf(name));
      if (columns.some((index) => index < 0)) {
        throw new Error('CSV headers must include name, email, dateOfBirth, gender, and position.');
      }
      const imported = rows.slice(1).map((cells) => ({
        name: cells[columns[0]] || '',
        email: cells[columns[1]] || '',
        dateOfBirth: cells[columns[2]] || '',
        gender: cells[columns[3]] === 'Female' ? 'Female' as const : 'Male' as const,
        position: (['GK', 'DEF', 'MID', 'FWD'].includes(cells[columns[4]] || '')
          ? cells[columns[4]]
          : 'MID') as PlayerPosition,
      }));
      if (imported.length > maxTeamInviteCount) {
        throw new Error(`This roster can include up to ${maxTeamInviteCount} invited players.`);
      }
      setTeamInviteDrafts(imported);
      setTeamRosterCsv(file);
    } catch (csvError) {
      setError(csvError instanceof Error ? csvError.message : 'Could not read the roster CSV.');
      setTeamRosterCsv(null);
    }
  };

  const submitRegistration = async (processPaymentNow: boolean) => {
    setError('');
    setStandbyRecommendedTeamId(null);

    if (mode !== 'waitlist' && !genderEligibility.allowed) {
      setError(genderEligibility.reason);
      return;
    }
    if (mode === 'team' && selectedLeague?.registrationAudience === 'free-agents-only') {
      setError('This event is open to free-agent registrations only.');
      return;
    }
    if (mode === 'split' && splitLeague?.registrationAudience === 'free-agents-only') {
      setError('This event is open to free-agent registrations only; team-code registration is disabled.');
      return;
    }

    if (mode !== 'waitlist' && (!waiverChecked || !waiverSignature.trim())) {
      setError('All required registration info and Digital Liability Waiver e-signature must be filled out.');
      return;
    }
    if (mode !== 'waitlist' && !safetyAcknowledged) {
      setError('Acknowledge the game safety notice before continuing to registration or payment.');
      return;
    }

    if (isSoloFlow || mode === 'split') {
      if (!auth.configured || !auth.isSignedIn || !auth.emailVerified || !auth.email) {
        setError('Sign in before continuing registration.');
        return;
      }
      if (playerEmail.trim().toLowerCase() !== auth.email.toLowerCase()) {
        setError('Player email must match the email on your signed-in account.');
        return;
      }
    }

    if (mode === 'on-call') {
      if (!onCallPartnerName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(onCallPartnerEmail)) {
        setError('Enter your on-call partner’s name and a valid email address.');
        return;
      }
      if (onCallPartnerEmail.trim().toLowerCase() === playerEmail.trim().toLowerCase()) {
        setError('Your partner must use a different email address.');
        return;
      }
    }

    if (mode !== 'waitlist' && processPaymentNow && checkoutAmountDue > 0 && !paymentAuthorized) {
      setError(`Check the payment authorization box to process $${formatMoney(checkoutAmountDue)} and mark registration Complete.`);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'waitlist') {
        const res = await fetch('/api/waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leagueId,
            name: playerName,
            email: playerEmail,
            entryType: waitlistType,
            position: isPickupTournamentFormat(selectedLeague?.tournamentEventFormat) ? position : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Waitlist signup failed');
        onDatabaseUpdate(data.db);
        setSuccessResult({
          title: data.waitlist?.kind === 'capacity' ? 'Added to the capacity waitlist' : 'Interest registered',
          subtitle:
            data.waitlist?.kind === 'capacity'
              ? `${playerName} joined the free waitlist for ${selectedLeague?.name}. We’ll email you if a spot opens; this does not reserve a place or charge a fee.`
              : `${playerName} added to the interest list for ${selectedLeague?.name}. No fee charged.`,
        });
      } else if (mode === 'team') {
        const token = await auth.getToken();
        if (!auth.configured || !auth.isSignedIn || !auth.emailVerified || !token) {
          throw new Error('Sign in before creating a team.');
        }
        if (captainEmail.trim().toLowerCase() !== auth.email?.toLowerCase()) {
          throw new Error('Captain email must match your verified account email.');
        }
        const res = await fetch('/api/register/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            leagueId,
            teamName,
            captainName,
            captainEmail,
            captainDateOfBirth,
            position,
            gender: playerGender,
            kitColor,
            paymentMode,
            splitTargetPlayers,
            promoCode,
            waiverSigned: waiverChecked,
            waiverSignatureName: waiverSignature,
            safetyAcknowledged,
            rosterInvites: teamInviteDrafts,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.canJoinWaitlist) {
            setWaitlistType('Team Captain');
            setMode('waitlist');
            setError('Capacity just filled. Join the free waitlist below; no fee is charged and a place is not reserved.');
            return;
          }
          if (data.db && data.team && data.captain) {
            onDatabaseUpdate(data.db);
            setSuccessResult({
              title: `${data.team.name} — Team saved`,
              subtitle: data.error || 'Team created, but invitation email delivery needs attention.',
              teamId: data.team.id,
              splitCode: data.team.splitPayCode,
              registrationStatus: data.captain.registrationStatus,
              teamRegistrationStatus: data.team.registrationStatus,
              teamConfirmed: data.team.isConfirmed,
              pendingAmount:
                data.team.totalFee > 0
                  ? paymentMode === 'full'
                    ? data.team.totalFee
                    : Math.min(data.team.totalFee, data.team.totalFee / Math.max(1, data.team.splitTargetPlayers))
                  : 0,
              requiresPaymentCheckout: data.team.totalFee > 0,
              checkoutUrl: data.checkoutUrl || undefined,
            });
            return;
          }
          throw new Error(data.error || 'Team registration failed');
        }
        onDatabaseUpdate(data.db);
        if (data.checkoutUrl) {
          window.location.assign(data.checkoutUrl);
          return;
        }
        const capStatus: 'Pending Payment' | 'Complete' = data.captain.registrationStatus || 'Pending Payment';
        const teamStatus: 'Pending Payment' | 'Complete' = data.team.registrationStatus || 'Pending Payment';
        setSuccessResult({
          title: `${data.team.name} — Team created`,
          subtitle:
          data.team.totalFee > 0
            ? `Your team is saved, but registration is not complete until the captain pays $${formatMoney(
                paymentMode === 'full'
                  ? data.team.totalFee
                  : Math.min(data.team.totalFee, data.team.totalFee / Math.max(1, data.team.splitTargetPlayers))
              )}. Invited players can pay their shares now; the team is confirmed when the full fee and roster minimum are met.`
              : `Your team is registered with no team balance due.`,
          teamId: data.team.id,
          playerId: data.captain.id,
          splitCode: data.team.splitPayCode,
          registrationStatus: capStatus,
          teamRegistrationStatus: teamStatus,
          teamConfirmed: data.team.isConfirmed,
          pendingAmount:
            data.team.totalFee > 0
              ? paymentMode === 'full'
                ? data.team.totalFee
                : Math.min(data.team.totalFee, data.team.totalFee / Math.max(1, data.team.splitTargetPlayers))
              : 0,
          requiresPaymentCheckout: data.team.totalFee > 0,
          checkoutUrl: data.checkoutUrl || undefined,
        });
      } else if (mode === 'split') {
        const token = await auth.getToken();
        if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
        const res = await fetch('/api/register/split-join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            splitPayCode: splitCode,
            playerName,
            playerEmail,
            dateOfBirth: playerDateOfBirth,
            position,
            gender: playerGender,
            waiverSigned: waiverChecked,
            waiverSignatureName: waiverSignature,
            safetyAcknowledged,
            paymentProcessed: processPaymentNow,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.standbyRecommended && matchedSplitTeam) {
            setStandbyRecommendedTeamId(matchedSplitTeam.id);
          }
          throw new Error(data.error || 'Split-pay join failed');
        }
        if (data.checkoutUrl) {
          window.location.assign(data.checkoutUrl);
          return;
        }
        onDatabaseUpdate(data.db);
        const pStatus: 'Pending Payment' | 'Complete' = data.player.registrationStatus || 'Pending Payment';
        const tStatus: 'Pending Payment' | 'Complete' = data.team.registrationStatus || 'Pending Payment';
        setSuccessResult({
          title:
            pStatus === 'Complete'
              ? `Joined ${data.team.name} — Complete`
              : `Joined ${data.team.name} — Pending Payment`,
          subtitle:
            pStatus !== 'Complete'
              ? `Info saved as PENDING PAYMENT. Complete your $${formatMoney(
                  checkoutAmountDue
                )} split payment to finalize registration.`
              : data.paidShare === 0
              ? `Team Paid in Full ($0 Free Join)! Registration Complete${data.autoFlippedCoEd ? ' (Co-Ed 4M/7F Auto-Flip activated!)' : ''}.`
              : `Your even team split ($${formatMoney(data.paidShare)}) is paid — player registration is Complete${
                  data.team.isConfirmed
                    ? ' The team is confirmed.'
                    : tStatus === 'Complete'
                    ? ' The team fee is paid; confirmation is pending the league roster minimum.'
                    : ''
                }.${data.autoFlippedCoEd ? ' (Co-Ed 4M/7F Auto-Flip activated!)' : ''}`,
          teamId: data.team.id,
          playerId: data.player.id,
          registrationStatus: pStatus,
          teamRegistrationStatus: tStatus,
          teamConfirmed: data.team.isConfirmed,
          pendingAmount: checkoutAmountDue,
        });
      } else {
        const token = await auth.getToken();
        if (!token) throw new Error('Your sign-in session has expired. Sign in again.');
        const res = await fetch('/api/register/solo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            leagueId,
            playerName,
            playerEmail,
            dateOfBirth: playerDateOfBirth,
            position,
            gender: playerGender,
            availableToSub: true,
            waiverSigned: waiverChecked,
            waiverSignatureName: waiverSignature,
            safetyAcknowledged,
            paymentProcessed: processPaymentNow,
            inviteFriend,
            friendName: inviteFriend ? friendName : undefined,
            friendEmail: inviteFriend ? friendEmail : undefined,
            friendGender: inviteFriend ? friendGender : undefined,
            friendPosition: inviteFriend ? friendPosition : undefined,
            onCallPartner:
              mode === 'on-call'
                ? {
                    partnerName: onCallPartnerName,
                    partnerEmail: onCallPartnerEmail,
                    partnerPhone: onCallPartnerPhone || undefined,
                    rotationMode: onCallRotationMode,
                    scheduleNotes: onCallScheduleNotes || undefined,
                  }
                : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.canJoinWaitlist) {
            setWaitlistType('Solo Player');
            setMode('waitlist');
            setError('Capacity just filled. Join the free waitlist below; no fee is charged and a place is not reserved.');
            return;
          }
          throw new Error(data.error || 'Free agent registration failed');
        }
        if (data.checkoutUrl) {
          const soloFee = selectedLeague?.entryFeeSolo ?? 250;
          if (mode === 'on-call') {
            onDatabaseUpdate(data.db);
            setSuccessResult({
              title: `On-Call Partnership — ${data.team.name}`,
              subtitle: `Your $${formatMoney(soloFee / 2)} share is ready for secure payment. Your partner receives a separate $${formatMoney(soloFee / 2)} Stripe link and the shared rotation plan is saved.`,
              teamId: data.team.id,
              playerId: data.player.id,
              registrationStatus: data.player.registrationStatus || 'Pending Payment',
              pendingAmount: soloFee / 2,
              checkoutUrl: data.checkoutUrl,
              partnerCheckoutUrl: data.partnerCheckoutUrl,
              partnerInviteDeliveryError: data.partnerInviteDeliveryError,
            });
            return;
          }
          window.location.assign(data.checkoutUrl);
          return;
        }
        onDatabaseUpdate(data.db);
        const soloFee = selectedLeague?.entryFeeSolo ?? 250;
        const paidShare = mode === 'on-call' ? soloFee / 2 : soloFee;
        const pStatus: 'Pending Payment' | 'Complete' = data.player.registrationStatus || 'Pending Payment';
        setSuccessResult({
          title:
            pStatus === 'Complete'
              ? `Free Agent Complete — Placed on ${data.team.name}`
              : `Free Agent Pending Payment — ${data.team.name}`,
          subtitle:
            pStatus !== 'Complete'
              ? mode === 'on-call'
                ? `On-call partnership saved. Pay your $${formatMoney(paidShare)} share now; your partner receives a secure Stripe link for their $${formatMoney(paidShare)} share.`
                : `Details saved as PENDING PAYMENT. Process $${soloFee} payment to mark Free Agent registration Complete.`
              : data.friendInvite
              ? `$${soloFee} paid for yourself (Complete). Friend invite sent to ${data.friendInvite.friendName} — when they accept, you pay +$${soloFee} for your friend ($${soloFee * 2} total paid by you for both).`
              : `$${soloFee} paid for yourself in ${selectedLeague?.name} — marked Complete on ${data.team.name}.`,
          teamId: data.team.id,
          playerId: data.player.id,
          registrationStatus: pStatus,
          pendingAmount: mode === 'on-call' ? soloFee / 2 : soloFee,
          friendInvite: data.friendInvite,
          partnerCheckoutUrl: data.partnerCheckoutUrl,
          partnerInviteDeliveryError: data.partnerInviteDeliveryError,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((mode === 'team' || isSoloFlow) && registrationStep < 2) {
      setError('');
      if (registrationStep === 0 && !leagueId) {
        setError('Select a league to continue.');
        return;
      }
      if (registrationStep === 1 && mode === 'team') {
        if (!teamName.trim() || !captainName.trim()) {
          setError('Enter your team name and captain name to continue.');
          return;
        }
        if (!auth.configured || !auth.isSignedIn || !auth.emailVerified || !auth.email) {
          setError('Sign in to create a team.');
          return;
        }
        if (
          captainEmail.trim().toLowerCase() !== auth.email.toLowerCase() ||
          teamInviteDrafts.some((invite) => !invite.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email))
        ) {
          setError('Use your verified captain email and complete every invited player’s name and email.');
          return;
        }
      }
      if (registrationStep === 1 && isSoloFlow && (!playerName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(playerEmail))) {
        setError('Enter your player name and a valid email address to continue.');
        return;
      }
      if (registrationStep === 1 && isSoloFlow && (!auth.isSignedIn || !auth.emailVerified || playerEmail.toLowerCase() !== auth.email?.toLowerCase())) {
        setError('Sign in and use your account email as your player email.');
        return;
      }
      if (
        registrationStep === 1 &&
        mode === 'on-call' &&
        (!onCallPartnerName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(onCallPartnerEmail))
      ) {
        setError('Enter your on-call partner’s name and valid email address.');
        return;
      }
      if (
        registrationStep === 1 &&
        mode === 'on-call' &&
        onCallPartnerEmail.trim().toLowerCase() === playerEmail.trim().toLowerCase()
      ) {
        setError('Your partner must use a different email address.');
        return;
      }
      setRegistrationStep((step) => Math.min(2, step + 1));
      return;
    }
    await submitRegistration(true);
  };

  const splitLinkUrl = successResult?.splitCode
    ? `${window.location.origin}/?join=${successResult.splitCode}`
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-3 lg:p-4">
      <div className="relative flex h-[100dvh] max-h-[100dvh] w-full max-w-5xl flex-col overflow-hidden rounded-none border border-white/10 bg-[#111821] p-3 shadow-2xl sm:h-auto sm:max-h-[calc(100dvh-1.5rem)] sm:rounded-2xl sm:p-5 lg:p-6">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/10 pb-3 sm:pb-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white tracking-tight sm:text-2xl">
              {mode === 'on-call' ? 'On-Call Split Registration' : 'Create or Join a Team'}
            </h2>
            <p className="mt-0.5 hidden text-sm text-slate-400 sm:block">
              {mode === 'on-call'
                ? 'Pair with a shift-based teammate, split the fee, and set your game-slot rotation.'
                : 'Create a team first, then share its join link so teammates can join and split the fee.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
            aria-label="Close registration"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {successResult ? (
          <div className="min-h-0 overflow-y-auto py-6 space-y-5">
            <div
              className={`rounded-xl border p-5 ${
                successResult.registrationStatus === 'Pending Payment'
                  ? 'border-amber-400/40 bg-amber-400/10'
                  : 'border-emerald-500/30 bg-emerald-500/10'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-full text-slate-950 shrink-0 ${
                      successResult.registrationStatus === 'Pending Payment'
                        ? 'bg-amber-400'
                        : 'bg-emerald-500'
                    }`}
                  >
                    <Check className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-xl font-bold text-white">
                      {successResult.title}
                    </h3>
                    <p className="text-sm text-slate-200 mt-0.5">{successResult.subtitle}</p>
                  </div>
                </div>
                {successResult.registrationStatus && (
                  <span
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-bold ${
                      successResult.registrationStatus === 'Complete'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    {successResult.registrationStatus.toUpperCase()}
                  </span>
                )}
              </div>
              {successResult.teamRegistrationStatus && (
                <p className="mt-3 text-xs text-slate-300">
                  Team confirmation:{' '}
                  <span className={successResult.teamConfirmed ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>
                    {successResult.teamConfirmed ? 'Confirmed' : 'Pending'}
                  </span>
                  {!successResult.teamConfirmed &&
                    ' — confirmation requires the full team fee and the league minimum roster.'}
                </p>
              )}

              {successResult.registrationStatus === 'Pending Payment' &&
                successResult.playerId &&
                (successResult.pendingAmount ?? 0) > 0 && (
                  <div className="mt-4 pt-4 border-t border-amber-400/25 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-amber-200">
                      Pay ${formatMoney(successResult.pendingAmount || 0)} securely now to finalize registration.
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const token = await auth.getToken();
                          if (!token) throw new Error('Sign in again before paying.');
                          const endpoint = successResult.requiresPaymentCheckout && successResult.teamId
                            ? `/api/teams/${successResult.teamId}/captain-payment-setup`
                            : `/api/players/${successResult.playerId}/complete-payment`;
                          const response = await fetch(endpoint, {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${token}` },
                          });
                          const data = await response.json();
                          if (!response.ok) throw new Error(data.error || 'Could not start secure payment.');
                          if (typeof data.checkoutUrl === 'string') {
                            window.location.assign(data.checkoutUrl);
                            return;
                          }
                          if (data.complete) {
                            setError('Payment is already complete. Refresh your registration status.');
                          }
                        } catch (paymentError) {
                          setError(paymentError instanceof Error ? paymentError.message : 'Could not start secure payment.');
                        }
                      }}
                      className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                    >
                      Pay ${formatMoney(successResult.pendingAmount || 0)} with Stripe
                    </button>
                  </div>
                )}

              {successResult.friendInvite && (
                <div className="mt-4 pt-4 border-t border-emerald-500/20 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-white">
                        Friend Invite ({successResult.friendInvite.status}):{' '}
                        {successResult.friendInvite.friendName}
                      </span>
                      <div className="text-emerald-200/80">
                        Accepting adds {successResult.friendInvite.friendName} after you pay +$
                        {successResult.friendInvite.friendFee} ($
                        {successResult.friendInvite.totalIfAccepted} total for both).
                      </div>
                    </div>
                    {successResult.friendInvite.status === 'Pending' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const token = await auth.getToken();
                              if (!token) throw new Error('Sign in again before paying.');
                              const response = await fetch(
                                `/api/free-agent-invites/${successResult.friendInvite!.id}/respond`,
                                {
                                  method: 'POST',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${token}`,
                                  },
                                  body: JSON.stringify({ decision: 'Accepted' }),
                                }
                              );
                              const data = await response.json();
                              if (!response.ok) throw new Error(data.error || 'Could not accept friend invite.');
                              if (typeof data.checkoutUrl === 'string') {
                                window.location.assign(data.checkoutUrl);
                                return;
                              }
                              onDatabaseUpdate(data.db);
                              setSuccessResult((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      subtitle: `Friend invite accepted! ${data.friendPlayer.name} joined your team. Total paid by you for both: $${data.invite.totalIfAccepted}.`,
                                      friendInvite: data.invite,
                                    }
                                  : null
                              );
                            } catch (requestError) {
                              setError(requestError instanceof Error ? requestError.message : 'Could not accept friend invite.');
                            }
                          }}
                          className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                        >
                          Pay Friend Fee (+${successResult.friendInvite.friendFee} → $
                          {successResult.friendInvite.totalIfAccepted} Total)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {successResult.partnerCheckoutUrl && (
                <div className="mt-4 pt-4 border-t border-emerald-500/20 space-y-2 text-xs">
                  <p className="font-semibold text-white">Partner payment link</p>
                  <p className="text-slate-400">
                    Share this secure Stripe link with {onCallPartnerName || 'your partner'}.
                  </p>
                  <input
                    type="text"
                    readOnly
                    value={successResult.partnerCheckoutUrl}
                    className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-xs font-mono text-slate-200"
                  />
                  {successResult.partnerInviteDeliveryError && (
                    <p className="text-amber-200">
                      Email delivery failed: {successResult.partnerInviteDeliveryError}. Copy the payment link above.
                    </p>
                  )}
                </div>
              )}

              {successResult.splitCode && (
                <div className="mt-4 pt-4 border-t border-emerald-500/20 space-y-2">
                  <p className="text-xs font-medium text-slate-300">
                    Team invite code — share now (Code:{' '}
                    <span className="font-mono-num text-amber-400">{successResult.splitCode}</span>)
                  </p>
                  <p className="text-[11px] text-slate-400">
                    The invite link is available as soon as the team is created. The team remains pending until its full fee is paid and the league roster minimum is met.
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={splitLinkUrl}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-xs font-mono text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(splitLinkUrl);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                      className="min-h-[38px] shrink-0 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/15 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}
              {error && <p role="alert" className="mt-4 text-xs text-rose-300">{error}</p>}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              {mode !== 'waitlist' && activeTargetLeague && (
                <button
                  type="button"
                  onClick={() => {
                    onGoToOverview(activeTargetLeague.id);
                    onClose();
                  }}
                  className="min-h-[42px] rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  Go to Overview
                </button>
              )}
              {mode !== 'waitlist' && activeTargetLeague && (
                <button
                  type="button"
                  onClick={() => {
                    onGoToHub(activeTargetLeague.id);
                    onClose();
                  }}
                  className="min-h-[42px] rounded-lg border border-emerald-400/40 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                >
                  View {activeTargetLeague.name} Hub
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
              >
                Close
              </button>
              {successResult.teamId &&
                (successResult.requiresPaymentCheckout || successResult.registrationStatus !== 'Pending Payment') && (
                <button
                  type="button"
                  onClick={async () => {
                    if (successResult.requiresPaymentCheckout) {
                      if (successResult.checkoutUrl) {
                        window.location.assign(successResult.checkoutUrl);
                        return;
                      }
                      try {
                        const token = await auth.getToken();
                        if (!token) throw new Error('Sign in again before setting up your card.');
                        const response = await fetch(
                          `/api/teams/${successResult.teamId}/captain-payment-setup`,
                          { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
                        );
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.error || 'Could not set up your card.');
                        if (typeof data.checkoutUrl === 'string') window.location.assign(data.checkoutUrl);
                      } catch (requestError) {
                        setError(requestError instanceof Error ? requestError.message : 'Card setup failed.');
                      }
                      return;
                    }
                    onGoToClubhouse(successResult.teamId!);
                    onClose();
                  }}
                  className="min-h-[42px] rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  {successResult.requiresPaymentCheckout ? 'Continue to Secure Payment' : 'Open Team Locker Room'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-3 flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1">
            {/* Registration Mode Selector */}
            <div className={`grid grid-cols-2 ${registrationModes.length === 5 ? 'sm:grid-cols-5' : registrationModes.length === 4 ? 'sm:grid-cols-4' : registrationModes.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-1.5 rounded-xl bg-[#090D12] p-1.5 border border-white/10`}>
              {registrationModes.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMode(opt.id);
                    if (opt.id === 'on-call') {
                      setInviteFriend(false);
                      setFriendName('');
                      setFriendEmail('');
                    }
                    setRegistrationStep(0);
                    setError('');
                    setSafetyAcknowledged(false);
                  }}
                  className={`min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === opt.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.icon}
                  <span className="whitespace-nowrap">{opt.label}</span>
                </button>
              ))}
            </div>

            {(mode === 'team' || isSoloFlow) && (
              <div className="grid grid-cols-3 gap-2" aria-label="Registration steps">
                {['League', mode === 'team' ? 'Team & roster' : 'Player details', 'Confirm'].map((step, index) => (
                  <div
                    key={step}
                    className={`rounded-lg px-2 py-2 text-center text-[11px] font-semibold ${
                      registrationStep === index
                        ? 'bg-emerald-500 text-slate-950'
                        : registrationStep > index
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-[#090D12] text-slate-500'
                    }`}
                  >
                    {index + 1}. {step}
                  </div>
                ))}
              </div>
            )}

            {/* Account gender selects eligible single-gender programs and Co-Ed roster slots. */}
            {mode !== 'waitlist' &&
              ((mode !== 'team' && !isSoloFlow) || registrationStep === 0) && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#090D12] px-4 py-3">
                <div>
                  <div className="text-xs font-semibold text-white">Player Account Gender</div>
                  <div className="text-[11px] text-slate-400">
                    {activeTargetLeague?.division === 'Male'
                      ? 'Male division — only Male players may register.'
                      : activeTargetLeague?.division === 'Female'
                        ? 'Female division — only Female players may register.'
                        : activeTargetLeague?.division === 'Co-Ed'
                          ? 'Co-Ed division — mixed-gender rosters follow the league caps.'
                          : activeTargetLeague?.division === 'Any'
                            ? 'Open division — players of any gender may register.'
                            : 'Choose your gender to see eligible leagues.'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {(['Female', 'Male'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setPlayerGender(g)}
                      className={`min-h-[34px] rounded-lg px-3.5 py-1 text-xs font-semibold cursor-pointer border ${
                        playerGender === g
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-[#111821] text-slate-300 border-white/10 hover:text-white'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode !== 'waitlist' &&
              ((mode !== 'team' && !isSoloFlow) || registrationStep === 0) &&
              !genderEligibility.allowed && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
                <span>{genderEligibility.reason}</span>
              </div>
            )}

            {((mode !== 'team' && !isSoloFlow) || registrationStep === 0) && (mode !== 'split' ? (
              db.leagues.length === 0 ? (
                <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-xs space-y-2">
                  <div className="font-semibold text-amber-200">
                    No Active Leagues Launched Yet
                  </div>
                  <p className="text-slate-300">
                    {mode === 'waitlist'
                      ? 'You can still join the general Early-Bird Interest & Waitlist below — we will notify you as soon as the first league opens!'
                      : 'Team and Solo registration will open when the first league is available.'}
                  </p>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Select League or Monthly Cash Cup
                  </label>
                  <select
                    value={leagueId}
                    onChange={(e) => {
                      setLeagueId(e.target.value);
                      setSafetyAcknowledged(false);
                      setPaymentAuthorized(false);
                    }}
                    className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  >
                    {db.leagues.map((lg) => {
                      const prize = computeDynamicPrizeDisplay(lg);
                      const elig = checkDivisionGenderEligibility(lg.division, playerGender);
                      return (
                        <option key={lg.id} value={lg.id}>
                          {!elig.allowed && mode !== 'waitlist' ? '[LOCKED] ' : `[${lg.status}] `}
                          {lg.name} ({lg.city} · {lg.division} {lg.format} · {prize.headlinePrize})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Existing Team Code or Join Link
                </label>
                <p className="mb-2 text-[11px] text-slate-400">
                  The team captain must create the full team first and share its code or link with you. This option joins that existing team; it does not create a new team.
                </p>
                {splitLeague?.registrationAudience === 'free-agents-only' && (
                  <p role="alert" className="mb-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    {splitLeague.name} is set to Free Agents Only, so joining an existing team is not available.
                  </p>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Enter the code shared by the captain"
                    value={splitCode}
                    onChange={(e) => setSplitCode(e.target.value.toUpperCase())}
                    className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm font-mono text-white placeholder:text-slate-500"
                  />
                  <select
                    aria-label="Quick pick team"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setSplitCode(e.target.value);
                    }}
                    className="rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-xs text-slate-300"
                  >
                    <option value="">Pick Team…</option>
                    {db.teams.map((t) => (
                      <option key={t.id} value={t.splitPayCode}>
                        {t.name} ({t.splitPayCode})
                        {t.amountPaid >= t.totalFee ? ' — $0 Paid in Full' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                {matchedSplitTeam && splitEvaluation && (
                  <div className="mt-2 rounded-xl border border-white/10 bg-[#090D12] p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {matchedSplitTeam.name} ·{' '}
                        <span className="text-emerald-400">
                          {matchedSplitTeam.amountPaid >= matchedSplitTeam.totalFee
                            ? '$0 Free Join (Team Paid in Full)'
                            : matchedSplitTeam.paymentMode === 'full'
                            ? 'No player fee (captain covers team fee)'
                            : `Split Share: $${formatMoney(checkoutAmountDue)}`}
                        </span>
                      </span>
                      <span className="font-mono-num text-slate-300">
                        Roster: {splitEvaluation.rosterCount}/{splitEvaluation.rosterCap}
                        {splitLeague?.division === 'Co-Ed'
                          ? ` · ${splitEvaluation.maleCount}/${splitEvaluation.maleCap}M · ${splitEvaluation.femaleCount}/${splitEvaluation.femaleCap}F`
                          : ''}
                      </span>
                    </div>
                    {matchedSplitTeam.paymentMode !== 'full' &&
                      matchedSplitTeam.amountPaid < matchedSplitTeam.totalFee &&
                      unallocatedSplitFee <= 0 && (
                        <div className="pt-1 text-amber-200">
                          The remaining team fee is already assigned to pending players or invitations.
                        </div>
                      )}
                    <div className="text-[11px] text-slate-400">
                      Team status: {matchedSplitTeam.isConfirmed ? 'Confirmed' : 'Pending payment or roster minimum.'}
                    </div>
                    {splitEvaluation.shouldAutoFlipTo4M7F && (
                      <div className="text-amber-300 font-medium">
                        {splitEvaluation.reason}
                      </div>
                    )}
                    {!splitEvaluation.allowed && splitEvaluation.standbyRecommended && (
                      <div className="space-y-2 pt-1 text-rose-300">
                        <div>{splitEvaluation.reason}</div>
                        <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 space-y-2">
                          <div className="text-xs text-amber-100">
                            Standby registration fee: ${formatMoney(standbyFee)}. Paid players are automatically promoted when an eligible spot opens.
                          </div>
                          {standbyFee > 0 && (
                            <label className="flex items-start gap-2 cursor-pointer text-xs text-slate-200">
                              <input
                                type="checkbox"
                                checked={standbyPaymentAuthorized}
                                onChange={(event) => setStandbyPaymentAuthorized(event.target.checked)}
                                className="mt-0.5 h-4 w-4 accent-amber-400"
                              />
                              <span>Continue to secure checkout to pay the ${formatMoney(standbyFee)} standby fee.</span>
                            </label>
                          )}
                          <button
                            type="button"
                            disabled={submitting || (standbyFee > 0 && !standbyPaymentAuthorized)}
                            onClick={handleJoinTeamStandby}
                            className="rounded-md border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 font-semibold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            {standbyFee > 0 ? `Pay $${formatMoney(standbyFee)} & Join Standby` : 'Join Standby Waitlist'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {activeTargetLeague &&
              ((mode !== 'team' && !isSoloFlow) || registrationStep === 0) && (
              <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2.5 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    <MapPin className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    <span>
                      Available Matchday Fields ({activeVenueFields.length}{' '}
                      {activeVenueFields.length === 1 ? 'Field' : 'Fields'})
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono-num text-amber-300">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span>25m 1st · 5m HT · 25m 2nd (55m)</span>
                  </span>
                </div>

                <div
                  className={`grid gap-2 ${
                    activeVenueFields.length >= 3
                      ? 'grid-cols-3'
                      : activeVenueFields.length === 2
                      ? 'grid-cols-2'
                      : 'grid-cols-1'
                  }`}
                >
                  {activeVenueFields.map((fieldLabel, idx) => (
                    <div
                      key={`${fieldLabel}_${idx}`}
                      className="rounded-lg border border-emerald-500/25 bg-[#111821] px-3 py-2 text-center font-semibold text-emerald-300"
                    >
                      {fieldLabel}
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-slate-400">
                  {activeVenue?.name || activeTargetLeague.locationName} has {activeVenueFields.length}{' '}
                  {activeVenueFields.length === 1 ? 'field' : 'fields'} ({activeVenueFields.join(', ')}). Fields are assigned randomly per match across each matchday schedule.
                </p>
              </div>
            )}

            {mode === 'team' && registrationStep === 1 && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Team Name
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Pier 9 Strikers"
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Captain Full Name
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Full name"
                      value={captainName}
                      onChange={(e) => setCaptainName(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Captain Email
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="captain@team.com"
                      value={captainEmail}
                      readOnly={auth.isSignedIn}
                      onChange={(e) => setCaptainEmail(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Captain Date of Birth (18+)
                    </label>
                    <input
                      type="date"
                      required
                      max={latestAdultBirthDate()}
                      value={captainDateOfBirth}
                      onChange={(event) => setCaptainDateOfBirth(event.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Promo Code (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. EARLY50"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm font-mono text-white"
                    />
                    {matchedPromo && (
                      <span className="text-[11px] text-emerald-400">
                        -${formatMoney(promoDiscountAmount)}{matchedPromo.discountPercent !== undefined ? ` (${matchedPromo.discountPercent}% off)` : ''} applied!
                      </span>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Jersey Color
                    </label>
                    <div className="flex items-center gap-2">
                      {['#10B981', '#F59E0B', '#38BDF8', '#FFFFFF', '#FB7185'].map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setKitColor(c)}
                          className={`h-9 w-9 rounded-lg border cursor-pointer ${
                            kitColor === c ? 'border-emerald-400 scale-105' : 'border-white/20 opacity-70'
                          }`}
                          style={{ backgroundColor: c }}
                          aria-label={`Kit color ${c}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {selectedLeague && (
                  <div className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">Roster plan</div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      League confirmation requires {selectedLeague.minPlayersToConfirm || 1} paid/active players. Invited players pay their share; the captain’s saved card is charged only for the remaining fee when the season starts.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    Expected squad size
                    <input
                      type="number"
                      min={Math.max(1, selectedLeague.minPlayersToConfirm || 1)}
                      max={selectedLeague.rosterMaxCap || 11}
                      value={splitTargetPlayers}
                      onChange={(event) =>
                        setSplitTargetPlayers(
                          Math.max(
                            selectedLeague.minPlayersToConfirm || 1,
                            Math.min(selectedLeague.rosterMaxCap || 11, Number(event.target.value) || 1)
                          )
                        )
                      }
                      className="w-16 rounded border border-white/15 bg-[#111821] px-2 py-1 text-right font-mono-num text-sm text-white"
                    />
                  </label>
                </div>
                <div className="text-[11px] text-emerald-300">
                  Team fee ${formatMoney(effectiveTeamFee)} · estimated player share $
                  {formatMoney(effectiveTeamFee / Math.max(1, splitTargetPlayers))} each
                </div>
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">Invite players by email</span>
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200">
                        <input
                          key={teamRosterCsv?.name || 'captain-roster-csv-empty'}
                          type="file"
                          accept=".csv,text/csv"
                          className="sr-only"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void importCaptainRosterCsv(file);
                          }}
                        />
                        {teamRosterCsv ? 'CSV loaded' : 'Upload roster CSV'}
                      </label>
                      <button
                        type="button"
                        disabled={teamInviteDrafts.length >= maxTeamInviteCount}
                        onClick={() =>
                          setTeamInviteDrafts((current) => [
                            ...current,
                            { name: '', email: '', dateOfBirth: '', gender: 'Male', position: 'MID' },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 disabled:opacity-40"
                      >
                        <UserPlus className="h-3.5 w-3.5" /> Add invite
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">CSV columns: name, email, dateOfBirth, gender, position. Each player signs their own waiver after accepting the emailed invitation.</p>
                  {teamInviteDrafts.length === 0 && (
                    <p className="text-[11px] text-slate-500">You can invite teammates now or add them later.</p>
                  )}
                  {teamInviteDrafts.map((invite, index) => (
                    <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.2fr_1fr_auto_auto_auto]">
                      <input
                        type="text"
                        aria-label={`Player ${index + 1} name`}
                        placeholder="Player name"
                        value={invite.name}
                        onChange={(event) =>
                          setTeamInviteDrafts((current) =>
                            current.map((entry, entryIndex) =>
                              entryIndex === index ? { ...entry, name: event.target.value } : entry
                            )
                          )
                        }
                        className="min-w-0 rounded-lg border border-white/15 bg-[#111821] px-2.5 py-2 text-xs text-white"
                      />
                      <input
                        type="email"
                        aria-label={`Player ${index + 1} email`}
                        placeholder="Player email"
                        value={invite.email}
                        onChange={(event) =>
                          setTeamInviteDrafts((current) =>
                            current.map((entry, entryIndex) =>
                              entryIndex === index ? { ...entry, email: event.target.value } : entry
                            )
                          )
                        }
                        className="min-w-0 rounded-lg border border-white/15 bg-[#111821] px-2.5 py-2 text-xs text-white"
                      />
                      <input
                        type="date"
                        aria-label={`Player ${index + 1} date of birth`}
                        required
                        max={latestAdultBirthDate()}
                        value={invite.dateOfBirth}
                        onChange={(event) =>
                          setTeamInviteDrafts((current) =>
                            current.map((entry, entryIndex) =>
                              entryIndex === index ? { ...entry, dateOfBirth: event.target.value } : entry
                            )
                          )
                        }
                        className="min-w-0 rounded-lg border border-white/15 bg-[#111821] px-2.5 py-2 text-xs text-white"
                      />
                      <select
                        aria-label={`Player ${index + 1} gender`}
                        value={invite.gender}
                        onChange={(event) =>
                          setTeamInviteDrafts((current) =>
                            current.map((entry, entryIndex) =>
                              entryIndex === index
                                ? { ...entry, gender: event.target.value as RosterInviteDraft['gender'] }
                                : entry
                            )
                          )
                        }
                        className="rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-xs text-white"
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                      </select>
                      <select
                        aria-label={`Player ${index + 1} position`}
                        value={invite.position}
                        onChange={(event) =>
                          setTeamInviteDrafts((current) =>
                            current.map((entry, entryIndex) =>
                              entryIndex === index
                                ? { ...entry, position: event.target.value as PlayerPosition }
                                : entry
                            )
                          )
                        }
                        className="rounded-lg border border-white/15 bg-[#111821] px-2 py-2 text-xs text-white"
                      >
                        {(['GK', 'DEF', 'MID', 'FWD'] as const).map((playerPosition) => (
                          <option key={playerPosition} value={playerPosition}>{playerPosition}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        aria-label={`Remove player ${index + 1}`}
                        onClick={() =>
                          setTeamInviteDrafts((current) => current.filter((_, entryIndex) => entryIndex !== index))
                        }
                        className="rounded-lg border border-rose-500/30 px-2.5 text-xs font-semibold text-rose-300"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                {!auth.configured || !auth.isSignedIn || !auth.emailVerified ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-xs text-amber-200">
                    <span>Sign in to create a team.</span>
                    {auth.configured && (
                      <SignInButton mode="modal">
                        <button type="button" className="rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950">
                          Sign in
                        </button>
                      </SignInButton>
                    )}
                  </div>
                ) : (
                  <p className="border-t border-white/10 pt-3 text-[11px] text-slate-400">
                    Captain account: <span className="text-emerald-300">{auth.email}</span>
                  </p>
                )}
                  </div>
                )}
              </>
            )}

            {mode !== 'team' &&
              (!isSoloFlow || registrationStep === 1) && (
              <>
              {(mode === 'split' || isSoloFlow) &&
                (!auth.configured || !auth.isSignedIn || !auth.emailVerified) && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-xs text-amber-200">
                    <span>
                      {!auth.configured
                        ? 'Secure sign-in is not configured.'
                        : auth.isSignedIn
                        ? 'Sign in again to continue registration.'
                        : 'Sign in to continue registration.'}
                    </span>
                    {auth.configured && (
                      <SignInButton mode="modal">
                        <button type="button" className="rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950">
                          Sign in
                        </button>
                      </SignInButton>
                    )}
                  </div>
                )}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Full name"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="player@email.com"
                    value={playerEmail}
                    readOnly={auth.isSignedIn}
                    onChange={(e) => setPlayerEmail(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                  />
                </div>
                {mode !== 'waitlist' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Date of Birth (18+)
                    </label>
                    <input
                      type="date"
                      required
                      max={latestAdultBirthDate()}
                      value={playerDateOfBirth}
                      onChange={(event) => setPlayerDateOfBirth(event.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    />
                  </div>
                )}
                {mode === 'waitlist' ? (
                  <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Interest Type
                    </label>
                    <select
                      value={waitlistType}
                      onChange={(e) => setWaitlistType(e.target.value as 'Team Captain' | 'Solo Player')}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    >
                        {selectedLeague?.registrationAudience !== 'free-agents-only' &&
                          !isPickupTournamentFormat(selectedLeague?.tournamentEventFormat) && (
                          <option value="Team Captain">Team Captain (Reserve Spot)</option>
                        )}
                      <option value="Solo Player">Solo Free Agent</option>
                    </select>
                  </div>
                  {selectedLeague?.tournamentEventFormat === 'pickup-soccer' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Preferred Position
                      </label>
                      <select
                        value={position}
                        onChange={(e) => setPosition(e.target.value as PlayerPosition)}
                        className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                      >
                        <option value="GK">GK — Goalkeeper</option>
                        <option value="DEF">DEF — Defender</option>
                        <option value="MID">MID — Midfielder</option>
                        <option value="FWD">FWD — Forward</option>
                      </select>
                    </div>
                  )}
                  </>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Preferred Position
                    </label>
                    <select
                      value={position}
                      onChange={(e) => setPosition(e.target.value as PlayerPosition)}
                      className="w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2.5 text-sm text-white"
                    >
                      <option value="GK">GK — Goalkeeper</option>
                      <option value="DEF">DEF — Defender</option>
                      <option value="MID">MID — Midfielder</option>
                      <option value="FWD">FWD — Forward</option>
                    </select>
                  </div>
                )}
              </div>
              </>
            )}

            {mode === 'on-call' && registrationStep === 1 && selectedLeague && (
              <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/5 p-4 space-y-3">
                <div>
                  <div className="text-xs font-semibold text-emerald-300">On-Call Split &amp; Rotation</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                    Two free-agent partners share one roster slot. Each partner pays half, and the shared rotation
                    is saved with the schedule.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="text-xs text-slate-300">
                    Partner full name
                    <input
                      type="text"
                      required
                      value={onCallPartnerName}
                      onChange={(event) => setOnCallPartnerName(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-300">
                    Partner email
                    <input
                      type="email"
                      required
                      value={onCallPartnerEmail}
                      onChange={(event) => setOnCallPartnerEmail(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-300">
                    Partner phone (optional)
                    <input
                      type="tel"
                      value={onCallPartnerPhone}
                      onChange={(event) => setOnCallPartnerPhone(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="text-xs text-slate-300">
                    Rotation plan
                    <select
                      value={onCallRotationMode}
                      onChange={(event) =>
                        setOnCallRotationMode(event.target.value as OnCallPartnerProfile['rotationMode'])
                      }
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                    >
                      <option value="alternate-games">Alternate games</option>
                      <option value="alternate-weeks">Alternate weeks</option>
                      <option value="flexible">Flexible / use shift notes</option>
                    </select>
                  </label>
                </div>
                <label className="block text-xs text-slate-300">
                  Shift / availability notes
                  <textarea
                    rows={2}
                    value={onCallScheduleNotes}
                    onChange={(event) => setOnCallScheduleNotes(event.target.value)}
                    placeholder="Example: Partner A takes odd weeks; Partner B takes shifts that conflict with call."
                    className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
                  />
                </label>
                <p className="text-[11px] text-slate-400">
                  Full fee ${formatMoney(selectedLeague.entryFeeSolo)} · your share $
                  {formatMoney(selectedLeague.entryFeeSolo / 2)} · partner share $
                  {formatMoney(selectedLeague.entryFeeSolo / 2)}
                </p>
                <p className="text-[11px] text-slate-400">
                  Free-agent roster limit: {selectedLeague.rosterMaxCap}. One on-call pair uses 2 spots,
                  so a 10-player roster supports 5 rotating pairs.
                </p>
              </div>
            )}

            {mode === 'solo' && registrationStep === 1 && selectedLeague && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-400/5 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-amber-300">
                      Free Agent Pricing &amp; Invite a Friend (Pay for Both)
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Free Agent registration charges ${selectedLeague.entryFeeSolo} for yourself. If you invite a friend and they accept, you pay ${selectedLeague.entryFeeSolo} + ${selectedLeague.entryFeeSolo} = ${selectedLeague.entryFeeSolo * 2} total for both.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 shrink-0 rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inviteFriend}
                      onChange={(e) => setInviteFriend(e.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    <span>Invite Friend (+${selectedLeague.entryFeeSolo})</span>
                  </label>
                </div>

                {inviteFriend && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-2 border-t border-white/10 text-xs">
                    <input
                      type="text"
                      required
                      placeholder="Friend Full Name"
                      value={friendName}
                      onChange={(e) => setFriendName(e.target.value)}
                      className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-white"
                    />
                    <input
                      type="email"
                      placeholder="Friend Email (optional)"
                      value={friendEmail}
                      onChange={(e) => setFriendEmail(e.target.value)}
                      className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-white"
                    />
                    <select
                      value={friendGender}
                      onChange={(e) => setFriendGender(e.target.value as 'Female' | 'Male')}
                      className="rounded-lg border border-white/15 bg-[#090D12] px-2.5 py-2 text-white"
                    >
                      <option value="Male">Friend: Male</option>
                      <option value="Female">Friend: Female</option>
                    </select>
                    <select
                      value={friendPosition}
                      onChange={(e) => setFriendPosition(e.target.value as PlayerPosition)}
                      className="rounded-lg border border-white/15 bg-[#090D12] px-2.5 py-2 text-white"
                    >
                      <option value="GK">Pos: GK</option>
                      <option value="DEF">Pos: DEF</option>
                      <option value="MID">Pos: MID</option>
                      <option value="FWD">Pos: FWD</option>
                    </select>
                  </div>
                )}
              </div>
            )}

            {mode !== 'waitlist' &&
              ((mode !== 'team' && !isSoloFlow) || registrationStep === 2) && (
              <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-3">
                <div className="space-y-3 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3">
                  <p className="text-xs leading-relaxed text-amber-100">
                    Before you check out, please note that the league host and platform aren't responsible for injuries or accidents during games or pickup runs. Play smart, stay safe, and look out for everyone on the pitch, court, or floor.
                  </p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Game safety acknowledgement">
                    <button
                      type="button"
                      aria-pressed={safetyAcknowledged}
                      onClick={() => {
                        setSafetyAcknowledged(true);
                        setError('');
                      }}
                      className={`min-h-10 rounded-lg px-4 py-2 text-xs font-semibold ${
                        safetyAcknowledged
                          ? 'bg-emerald-500 text-slate-950'
                          : 'border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/10'
                      }`}
                    >
                      Yes, I understand
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-10 rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5"
                    >
                      No, exit registration
                    </button>
                  </div>
                </div>
                <div className="text-xs font-semibold text-white">
                  Digital Liability Waiver &amp; Cash-Prize Rules
                </div>
                {db.brand.waiverDocumentUrl && (
                  <a
                    href={db.brand.waiverDocumentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex text-xs font-semibold text-emerald-300 underline"
                  >
                    Read {db.brand.waiverDocumentName || 'the waiver document'} (PDF)
                  </a>
                )}
                <p className="text-xs text-slate-400 leading-relaxed">
                  {db.brand.rulesSummary}
                </p>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={waiverChecked}
                    onChange={(e) => setWaiverChecked(e.target.checked)}
                    className="mt-0.5 h-5 w-5 rounded border-white/20 bg-[#111821]"
                  />
                  <span className="text-xs text-slate-200">
                    I have read and agree to the Participant Liability Waiver and league conduct rules.
                  </span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Type full legal name as e-signature"
                  value={waiverSignature}
                  onChange={(e) => setWaiverSignature(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                />
              </div>
            )}

            {mode !== 'waitlist' &&
              ((mode !== 'team' && !isSoloFlow) || registrationStep === 2) &&
              safetyAcknowledged && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2.5">
                {mode === 'team' ? (
                  <>
                    <div className="text-xs font-semibold text-white">Secure registration payment</div>
                    <p className="text-xs text-slate-300">
                      The captain pays their selected team-fee share during registration. Invited players can pay their shares now; the team is accepted once the full fee and roster minimum are met.
                    </p>
                    <div className="text-[11px] text-emerald-300">
                      Team fee: ${formatMoney(effectiveTeamFee)} · Due now: ${formatMoney(checkoutAmountDue)}.
                    </div>
                    {checkoutAmountDue > 0 && (
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={paymentAuthorized}
                          onChange={(event) => setPaymentAuthorized(event.target.checked)}
                          className="mt-0.5 h-5 w-5 rounded border-white/20 bg-[#111821] accent-emerald-500"
                        />
                        <span className="text-xs text-slate-200">
                          Continue to Stripe to pay ${formatMoney(checkoutAmountDue)} now. The registration is not complete until payment succeeds.
                        </span>
                      </label>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Payment Checkout (Required to Mark Registration Complete)
                      </span>
                      <span className="font-mono-num text-sm font-bold text-emerald-400">
                        Due Today: ${formatMoney(checkoutAmountDue)}
                      </span>
                    </div>
                    {checkoutAmountDue > 0 ? (
                  <>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={paymentAuthorized}
                        onChange={(e) => setPaymentAuthorized(e.target.checked)}
                        className="mt-0.5 h-5 w-5 rounded border-white/20 bg-[#111821] accent-emerald-500"
                      />
                      <span className="text-xs text-slate-200">
                        Continue to Stripe Checkout to pay ${formatMoney(checkoutAmountDue)}. Registration is Complete only after payment succeeds.
                      </span>
                    </label>
                    <p className="text-[11px] text-slate-400">
                      Registration is marked Complete only after all required info is submitted and payment is processed.
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-emerald-300">
                    $0 due today — submitting completes registration immediately.
                  </p>
                )}
                  </>
                )}
              </div>
            )}

            {error && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <span>{error}</span>
                {standbyRecommendedTeamId && !splitEvaluation?.standbyRecommended && (
                  <div className="flex items-center gap-2">
                    {standbyFee > 0 && (
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={standbyPaymentAuthorized}
                          onChange={(event) => setStandbyPaymentAuthorized(event.target.checked)}
                        />
                        Pay ${formatMoney(standbyFee)}
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={submitting || (standbyFee > 0 && !standbyPaymentAuthorized)}
                      onClick={handleJoinTeamStandby}
                      className="rounded-md bg-amber-400 px-3 py-1 font-semibold text-slate-950 disabled:opacity-40 cursor-pointer"
                    >
                      Join Standby
                    </button>
                  </div>
                )}
              </div>
            )}

            </div>
            <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 pb-[env(safe-area-inset-bottom)]">
              <div className="text-xs text-slate-400">
                {mode === 'solo' && selectedLeague && (
                  <span>
                    {inviteFriend ? (
                      <>
                        Self now:{' '}
                        <span className="font-mono-num font-bold text-emerald-400">
                          ${selectedLeague.entryFeeSolo}
                        </span>{' '}
                        · Total on Friend Accept:{' '}
                        <span className="font-mono-num font-bold text-amber-300">
                          ${selectedLeague.entryFeeSolo * 2}
                        </span>
                      </>
                    ) : (
                      <>
                        Free Agent Fee (Yourself):{' '}
                        <span className="font-mono-num font-bold text-emerald-400">
                          ${selectedLeague.entryFeeSolo}
                        </span>
                      </>
                    )}
                  </span>
                )}
                {mode === 'waitlist' && (
                  <span>No payment required today — reserves priority pre-season spot.</span>
                )}
                {mode === 'team' && registrationStep === 2 && (
                  <span>Due now: ${formatMoney(checkoutAmountDue)}. Invited players pay their shares before the season starts.</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {(mode === 'team' || isSoloFlow) && registrationStep > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setRegistrationStep((step) => Math.max(0, step - 1));
                    }}
                    className="min-h-[42px] rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
                  >
                    Back
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
                >
                  Cancel
                </button>
                {!standbyRegistration &&
                  isSoloFlow &&
                  checkoutAmountDue > 0 &&
                  registrationStep === 2 && (
                  <button
                    type="button"
                    disabled={submitting || !genderEligibility.allowed || db.leagues.length === 0}
                    onClick={() => void submitRegistration(false)}
                    className="min-h-[42px] rounded-lg border border-amber-400/35 bg-amber-400/10 px-3.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-400/20 disabled:opacity-50 cursor-pointer"
                  >
                    Save Info (Pending Payment)
                  </button>
                )}
                {!standbyRegistration && (
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      (mode !== 'waitlist' && !genderEligibility.allowed) ||
                      (mode === 'team' && selectedLeague?.registrationAudience === 'free-agents-only') ||
                      (mode === 'split' && splitLeague?.registrationAudience === 'free-agents-only') ||
                      (mode !== 'waitlist' &&
                        ((mode !== 'team' && !isSoloFlow) || registrationStep === 2) &&
                        !safetyAcknowledged) ||
                      (mode !== 'waitlist' &&
                        checkoutAmountDue > 0 &&
                        !paymentAuthorized &&
                        ((!isSoloFlow && mode !== 'team') || registrationStep === 2)) ||
                      ((mode === 'team' || isSoloFlow) && db.leagues.length === 0)
                    }
                    className="min-h-[42px] rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting
                      ? 'Submitting…'
                      : (mode === 'team' || isSoloFlow) && registrationStep < 2
                      ? 'Next'
                      : mode === 'team'
                      ? effectiveTeamFee > 0
                        ? `Create Team & Pay $${formatMoney(checkoutAmountDue)}`
                        : 'Create team'
                      : mode === 'waitlist'
                      ? 'Join Early-Bird Waitlist'
                      : checkoutAmountDue > 0
                      ? `Pay $${formatMoney(checkoutAmountDue)} & Complete`
                      : 'Complete Registration ($0)'}
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
