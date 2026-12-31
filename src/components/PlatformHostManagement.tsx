import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { StandardModal } from './StandardModal.tsx';
import type { HostPerk, HostSetupProfile, HostingPlan } from '../types.ts';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

interface HostRow {
  userId: string;
  email: string;
  createdAt: string;
  profile?: HostSetupProfile;
  perks: Array<HostPerk & { monthsRemaining?: number }>;
  activeSubscription?: {
    planId: HostingPlan['id'];
    billingTermMonths?: number;
    promoPurchaseTermMonths?: number;
    billingCycle: 'monthly' | 'season' | 'promo' | 'event';
    currentPeriodEnd?: string;
    hasStripeSubscription: boolean;
  };
  planTier: string;
  stripeStatus: string;
  paymentStatus: 'paid' | 'complimentary' | 'past_due' | 'cancelled' | 'unpaid';
  hasActiveEntitlement: boolean;
  teamCount: number;
  playerCount: number;
  eventCount: number;
  activeSports: string[];
  lastLoginAt?: string;
  lastActivityAt?: string;
  auditHistory?: Array<{
    id: string;
    adminEmail: string;
    action: string;
    createdAt: string;
  }>;
}

interface HostsResult {
  hosts?: HostRow[];
  plans?: HostingPlan[];
  metrics?: {
    totalHosts: number;
    organizationBreakdown: { business: number; personal: number; school: number };
    activeEvents: number;
    onCallUsage: number;
  };
  error?: string;
}

async function responseJson<T>(response: Response): Promise<T & { error?: string }> {
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || 'The host-management request failed.');
  return result;
}

function displayDate(value?: string): string {
  if (!value) return 'No activity recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

function newHostCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export const PlatformHostManagement: React.FC = () => {
  const auth = useAppAuth();
  const [hosts, setHosts] = useState<HostRow[]>([]);
  const [hostingPlans, setHostingPlans] = useState<HostingPlan[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const setStatus = (message: string) => notifyToastFromMessage(message);
  const [codeDraft, setCodeDraft] = useState<Record<string, string>>({});
  const [graceDaysDraft, setGraceDaysDraft] = useState<Record<string, string>>({});
  const [perkType, setPerkType] = useState<'tier-pass' | 'discount'>('tier-pass');
  const [perkMonths, setPerkMonths] = useState('1');
  const [discountPercent, setDiscountPercent] = useState('10');
  const [perkReason, setPerkReason] = useState('');
  const [hostSearch, setHostSearch] = useState('');
  const [organizationFilter, setOrganizationFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [planTierDraft, setPlanTierDraft] = useState<HostingPlan['id']>('starter');
  const [planTermDraft, setPlanTermDraft] = useState<4 | 8 | 12>(4);
  const [metrics, setMetrics] = useState<HostsResult['metrics']>();
  const [hostControlsOpen, setHostControlsOpen] = useState(false);
  const [perkModalOpen, setPerkModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: 'grant'; host: HostRow; months: 1 | 4 }
    | { kind: 'revoke'; host: HostRow; perk: HostPerk }
    | { kind: 'change-plan'; host: HostRow; plan: HostingPlan; termMonths: 4 | 8 | 12; amountCad: number }
    | { kind: 'deactivate'; host: HostRow }
    | null
  >(null);

  const filteredHosts = useMemo(() => {
    const query = hostSearch.trim().toLowerCase();
    return hosts.filter((host) => {
      const profile = host.profile;
      const matchesSearch =
        !query ||
        [
          host.email,
          profile?.adminName,
          profile?.leagueName,
          profile?.setupCode,
        ].some((value) => value?.toLowerCase().includes(query));
      const matchesOrganization =
        organizationFilter === 'all' || profile?.organizationType === organizationFilter;
      const matchesTier = tierFilter === 'all' || host.planTier === tierFilter;
      const matchesPayment = paymentFilter === 'all' || host.paymentStatus === paymentFilter;
      return matchesSearch && matchesOrganization && matchesTier && matchesPayment;
    });
  }, [hosts, hostSearch, organizationFilter, tierFilter, paymentFilter]);
  const selectedHost = useMemo(
    () => filteredHosts.find((host) => host.userId === selectedUserId),
    [filteredHosts, selectedUserId]
  );

  useEffect(() => {
    if (filteredHosts.some((host) => host.userId === selectedUserId)) return;
    setSelectedUserId(filteredHosts[0]?.userId || '');
  }, [filteredHosts, selectedUserId]);

  useEffect(() => {
    if (!selectedHost) return;
    setPlanTierDraft(selectedHost.activeSubscription?.planId || 'starter');
    const billingTermMonths = selectedHost.activeSubscription?.billingTermMonths;
    setPlanTermDraft(billingTermMonths === 8 || billingTermMonths === 12 ? billingTermMonths : 4);
  }, [selectedHost]);

  const loadHosts = useCallback(async () => {
    const token = await auth.getToken();
    if (!token) throw new Error('Sign in with the platform-owner account to manage hosts.');
    const response = await fetch('/api/admin/hosts', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await responseJson<HostsResult>(response);
    const nextHosts = result.hosts || [];
    setHosts(nextHosts);
    setHostingPlans(result.plans || []);
    setMetrics(result.metrics);
    setSelectedUserId((current) =>
      nextHosts.some((host) => host.userId === current) ? current : nextHosts[0]?.userId || ''
    );
    setCodeDraft((current) => Object.fromEntries(nextHosts.map((host) => [
      host.userId,
      current[host.userId] || host.profile?.setupCode || newHostCode(),
    ])));
    setGraceDaysDraft((current) => Object.fromEntries(nextHosts.map((host) => [
      host.userId,
      current[host.userId] || '0',
    ])));
  }, [auth.getToken]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadHosts().catch((error: unknown) => {
      if (active) setStatus(error instanceof Error ? error.message : 'Could not load host accounts.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadHosts]);

  const send = async (path: string, method: string, body?: Record<string, unknown>) => {
    const token = await auth.getToken();
    if (!token) throw new Error('Your platform-owner session has expired. Sign in again.');
    const response = await fetch(path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return responseJson<{ perk?: HostPerk }>(response);
  };

  const exportDirectory = async () => {
    setBusy('export');
    try {
      const token = await auth.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to export host records.');
      const response = await fetch('/api/admin/hosts/export.csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error || 'Could not export host records.');
      }
      const downloadUrl = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = 'ball-out-host-directory-and-perks.csv';
      anchor.click();
      URL.revokeObjectURL(downloadUrl);
      setStatus('Host directory and perk history exported.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not export host records.');
    } finally {
      setBusy('');
    }
  };

  const saveControls = async (host: HostRow, changes: Record<string, unknown>, action: string) => {
    setBusy(`${host.userId}:${action}`);
    setStatus('');
    try {
      await send(`/api/admin/hosts/${host.userId}`, 'PATCH', changes);
      await loadHosts();
      setStatus('Host controls saved.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not save host controls.');
    } finally {
      setBusy('');
    }
  };

  const grantPerk = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedHost) return;
    setBusy('grant-perk');
    setStatus('');
    try {
      const months = Number(perkMonths);
      await send(`/api/admin/hosts/${selectedHost.userId}/perks`, 'POST', {
        type: perkType,
        months,
        ...(perkType === 'discount' ? { discountPercent: Number(discountPercent) } : {}),
        reason: perkReason,
      });
      setPerkReason('');
      await loadHosts();
      setStatus('Perk added to the host ledger.');
      setPerkModalOpen(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not grant host perk.');
    } finally {
      setBusy('');
    }
  };

  const grantTierPass = async (host: HostRow, months: 1 | 4) => {
    setBusy(`${host.userId}:tier-pass:${months}`);
    setStatus('');
    try {
      await send(`/api/admin/hosts/${host.userId}/perks`, 'POST', {
        type: 'tier-pass',
        months,
        reason: `Super-Admin ${months}-month tier pass`,
      });
      await loadHosts();
      setStatus(`${months}-month tier pass granted to ${host.profile?.adminName || host.email}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not grant the tier pass.');
    } finally {
      setBusy('');
    }
  };

  const revokePerk = async (perk: HostPerk) => {
    if (!selectedHost) return;
    setBusy(`revoke:${perk.id}`);
    setStatus('');
    try {
      await send(`/api/admin/hosts/${selectedHost.userId}/perks/${perk.id}`, 'DELETE');
      await loadHosts();
      setStatus('Perk revoked. Other ledger entries were not changed.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not revoke host perk.');
    } finally {
      setBusy('');
    }
  };

  const changeHostingPlan = async (
    host: HostRow,
    plan: HostingPlan,
    termMonths: 4 | 8 | 12
  ) => {
    setBusy(`${host.userId}:plan`);
    setStatus('');
    try {
      await send(`/api/admin/hosts/${host.userId}/plan`, 'PATCH', {
        planId: plan.id,
        termMonths,
      });
      await loadHosts();
      setStatus(`${plan.name} was set to renew every ${termMonths} months.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not change the host plan.');
    } finally {
      setBusy('');
    }
  };

  const deactivateHost = async (host: HostRow) => {
    setBusy(`${host.userId}:deactivate`);
    setStatus('');
    try {
      await send(`/api/admin/hosts/${host.userId}`, 'DELETE');
      await loadHosts();
      setStatus(`Host access for ${host.email} was deactivated. Hosted records were preserved.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not deactivate the host account.');
    } finally {
      setBusy('');
    }
  };

  const confirmPendingAction = async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    if (action.kind === 'grant') await grantTierPass(action.host, action.months);
    else if (action.kind === 'revoke') await revokePerk(action.perk);
    else if (action.kind === 'change-plan') {
      await changeHostingPlan(action.host, action.plan, action.termMonths);
    } else await deactivateHost(action.host);
    setPendingAction(null);
  };

  const selectedPlanDraft = hostingPlans.find((plan) => plan.id === planTierDraft);
  const planAssignmentAmount =
    typeof selectedPlanDraft?.monthlyPriceCad !== 'number' ||
    !Number.isFinite(selectedPlanDraft.monthlyPriceCad)
      ? null
      : selectedPlanDraft.monthlyPriceCad * planTermDraft;

  return (
    <section className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-bold text-white">Platform Host Accounts</h2>
        <p className="mt-1 max-w-4xl text-sm text-slate-400">
          Review organizer health, reset host codes, manage access, and issue independently revocable perks.
        </p>
      </header>

      {loading ? (
        <div className="rounded-xl border border-white/10 bg-[#111821] p-5 text-sm text-slate-400">Loading verified host accounts…</div>
      ) : hosts.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#111821] p-5 text-sm text-slate-400">No verified organizer accounts yet.</div>
      ) : (
        <>
        {metrics && (
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {[
              ['Total hosts', metrics.totalHosts],
              ['Business / Personal / School', `${metrics.organizationBreakdown.business} / ${metrics.organizationBreakdown.personal} / ${metrics.organizationBreakdown.school}`],
              ['Active events', metrics.activeEvents],
              ['On-Call participants', metrics.onCallUsage],
              ['Paid or complimentary', hosts.filter((host) => host.hasActiveEntitlement).length],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
                <p className="mt-2 text-xl font-bold text-white">{value}</p>
              </div>
            ))}
          </section>
        )}
        <section className="space-y-4 rounded-xl border border-white/10 bg-[#111821] p-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-white">One-time host onboarding profiles</h3>
                <p className="mt-1 text-sm text-slate-400">Search or filter verified host accounts, review saved onboarding details, and grant a tier pass.</p>
              </div>
              <button type="button" disabled={busy !== ''} onClick={() => void exportDirectory()} className="min-h-10 rounded-lg border border-white/15 px-3 text-sm font-semibold text-white disabled:opacity-50">
                {busy === 'export' ? 'Exporting…' : 'Export directory + perks CSV'}
              </button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs text-slate-400">Search name, league, email, or 6-digit code
              <input value={hostSearch} onChange={(event) => setHostSearch(event.target.value)} placeholder="Search hosts…" className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white" />
            </label>
            <label className="text-xs text-slate-400">Organization type
              <select value={organizationFilter} onChange={(event) => setOrganizationFilter(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="all">All organizations</option>
                <option value="business">Business</option>
                <option value="personal">Personal</option>
                <option value="school">School</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Tier
              <select value={tierFilter} onChange={(event) => setTierFilter(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="all">All tiers</option>
                <option value="none">No active tier</option>
                <option value="starter">Starter</option>
                <option value="league">Pro Club</option>
                <option value="club">Enterprise</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">Payment status
              <select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white">
                <option value="all">All payment statuses</option>
                <option value="paid">Paid subscription</option>
                <option value="complimentary">Pass / grace access</option>
                <option value="past_due">Past due</option>
                <option value="cancelled">Cancelled</option>
                <option value="unpaid">Unpaid</option>
              </select>
            </label>
          </div>
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[1050px] text-left text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="pb-3 pr-3">Admin Name</th>
                  <th className="pb-3 pr-3">League Name</th>
                  <th className="pb-3 pr-3">Organization</th>
                  <th className="pb-3 pr-3">Invite code</th>
                  <th className="pb-3 pr-3">Tier</th>
                  <th className="pb-3 pr-3">Payment</th>
                  <th className="pb-3 pr-3">Status</th>
                  <th className="pb-3">Grant pass</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredHosts.map((host) => {
                  const setupComplete = Boolean(host.profile?.setupCompletedAt);
                  const hostStatus = host.profile?.deactivatedAt
                    ? 'Deactivation pending'
                    : host.profile?.status === 'paused'
                      ? 'Paused'
                    : setupComplete
                      ? 'Active'
                      : 'Setup incomplete';
                  const tierLabel: Record<string, string> = {
                    none: 'None',
                    starter: 'Starter',
                    league: 'Pro Club',
                    club: 'Enterprise',
                  };
                  const paymentLabel: Record<HostRow['paymentStatus'], string> = {
                    paid: 'Paid',
                    complimentary: 'Pass / grace',
                    past_due: 'Past due',
                    cancelled: 'Cancelled',
                    unpaid: 'Unpaid',
                  };
                  return (
                    <tr key={host.userId} className={selectedUserId === host.userId ? 'bg-emerald-500/5' : ''}>
                      <td className="py-3 pr-3">
                        <button type="button" onClick={() => setSelectedUserId(host.userId)} className="text-left font-semibold text-white hover:text-emerald-200">
                          {host.profile?.adminName || '—'}
                        </button>
                        <span className="mt-1 block text-[10px] text-slate-500">{host.email}</span>
                      </td>
                      <td className="py-3 pr-3 text-slate-200">{host.profile?.leagueName || '—'}</td>
                      <td className="py-3 pr-3 capitalize text-slate-300">{host.profile?.organizationType || '—'}</td>
                      <td className="py-3 pr-3 font-mono tracking-widest text-slate-200">{host.profile?.setupCode || '—'}</td>
                      <td className="py-3 pr-3 text-slate-200">{tierLabel[host.planTier] || host.planTier}</td>
                      <td className="py-3 pr-3">
                        <span className={host.hasActiveEntitlement ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-200'}>
                          {paymentLabel[host.paymentStatus]}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <span className={hostStatus === 'Paused' || hostStatus === 'Deactivation pending' ? 'text-rose-300' : hostStatus === 'Active' ? 'text-emerald-300' : 'text-amber-200'}>
                          {hostStatus}
                        </span>
                      </td>
                      <td className="py-3">
                        <div className="flex gap-2">
                          <button type="button" disabled={busy !== ''} onClick={() => setPendingAction({ kind: 'grant', host, months: 1 })} className="rounded-md border border-emerald-400/30 px-2 py-1.5 font-semibold text-emerald-200 disabled:opacity-50">
                            {busy === `${host.userId}:tier-pass:1` ? 'Granting…' : '1 month'}
                          </button>
                          <button type="button" disabled={busy !== ''} onClick={() => setPendingAction({ kind: 'grant', host, months: 4 })} className="rounded-md border border-emerald-400/30 px-2 py-1.5 font-semibold text-emerald-200 disabled:opacity-50">
                            {busy === `${host.userId}:tier-pass:4` ? 'Granting…' : '4 months'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredHosts.length === 0 && (
                  <tr><td colSpan={8} className="py-8 text-center text-sm text-slate-400">
                    {paymentFilter === 'paid' ? 'No paid host accounts yet.' : 'No host accounts match these filters.'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 lg:hidden">
            {filteredHosts.map((host) => {
              const tierLabel: Record<string, string> = {
                none: 'No active plan',
                starter: 'Starter',
                league: 'Pro Club',
                club: 'Enterprise',
              };
              const paymentLabel: Record<HostRow['paymentStatus'], string> = {
                paid: 'Paid',
                complimentary: 'Pass / grace',
                past_due: 'Past due',
                cancelled: 'Cancelled',
                unpaid: 'Unpaid',
              };
              const hostStatus = host.profile?.deactivatedAt
                ? 'Deactivation pending'
                : host.profile?.status === 'paused'
                  ? 'Paused'
                  : host.profile?.setupCompletedAt
                    ? 'Active'
                    : 'Setup incomplete';
              return (
                <article key={host.userId} className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedUserId(host.userId)}
                      className="min-w-0 text-left"
                    >
                      <span className="block break-words text-sm font-bold text-white">
                        {host.profile?.adminName || 'Host admin not set'}
                      </span>
                      <span className="mt-1 block break-all text-xs text-slate-400">{host.email}</span>
                    </button>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${
                      host.hasActiveEntitlement ? 'bg-emerald-400/10 text-emerald-200' : 'bg-amber-400/10 text-amber-200'
                    }`}>
                      {paymentLabel[host.paymentStatus]}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-white/5 bg-[#111821] p-2.5">
                      <dt className="text-slate-500">League</dt>
                      <dd className="mt-1 break-words font-semibold text-slate-200">{host.profile?.leagueName || '—'}</dd>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#111821] p-2.5">
                      <dt className="text-slate-500">Tier</dt>
                      <dd className="mt-1 font-semibold text-slate-200">{tierLabel[host.planTier] || host.planTier}</dd>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#111821] p-2.5">
                      <dt className="text-slate-500">Organization</dt>
                      <dd className="mt-1 capitalize font-semibold text-slate-200">{host.profile?.organizationType || '—'}</dd>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-[#111821] p-2.5">
                      <dt className="text-slate-500">Status</dt>
                      <dd className={`mt-1 font-semibold ${
                        hostStatus === 'Paused' || hostStatus === 'Deactivation pending'
                          ? 'text-rose-200'
                          : hostStatus === 'Active'
                            ? 'text-emerald-200'
                            : 'text-amber-200'
                      }`}>{hostStatus}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
                    <button
                      type="button"
                      disabled={busy !== ''}
                      onClick={() => setPendingAction({ kind: 'grant', host, months: 1 })}
                      className="min-h-9 flex-1 rounded-lg border border-emerald-400/30 px-3 text-xs font-semibold text-emerald-200 disabled:opacity-50"
                    >
                      {busy === `${host.userId}:tier-pass:1` ? 'Granting…' : 'Grant 1 month'}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== ''}
                      onClick={() => setPendingAction({ kind: 'grant', host, months: 4 })}
                      className="min-h-9 flex-1 rounded-lg border border-emerald-400/30 px-3 text-xs font-semibold text-emerald-200 disabled:opacity-50"
                    >
                      {busy === `${host.userId}:tier-pass:4` ? 'Granting…' : 'Grant 4 months'}
                    </button>
                  </div>
                </article>
              );
            })}
            {filteredHosts.length === 0 && (
              <p className="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-slate-400">
                {paymentFilter === 'paid' ? 'No paid host accounts yet.' : 'No host accounts match these filters.'}
              </p>
            )}
          </div>
          <p className="mt-3 text-[11px] text-slate-500">{filteredHosts.length} of {hosts.length} host accounts</p>
        </section>
        <div className="grid gap-5 xl:grid-cols-[minmax(260px,0.8fr)_minmax(0,2fr)]">
          <nav aria-label="Host accounts" className="hidden space-y-2 xl:block">
            {filteredHosts.map((host) => (
              <button
                key={host.userId}
                type="button"
                onClick={() => setSelectedUserId(host.userId)}
                aria-pressed={selectedUserId === host.userId}
                className={`w-full rounded-xl border p-4 text-left ${selectedUserId === host.userId ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-white/10 bg-[#111821] hover:bg-white/5'}`}
              >
                <span className="block break-all text-sm font-bold text-white">{host.email}</span>
                <span className="mt-1 block text-xs text-slate-400">{host.profile?.deactivatedAt ? 'Deactivation pending' : host.profile?.status === 'paused' ? 'Paused' : host.planTier} · {host.stripeStatus}</span>
                {host.profile?.followUpRequired && <span className="mt-2 inline-block rounded-full bg-amber-400/10 px-2 py-1 text-[10px] font-bold text-amber-200">Follow-up</span>}
              </button>
            ))}
          </nav>

          {selectedHost && (
            <div className="space-y-4">
              <section className="rounded-xl border border-white/10 bg-[#111821] p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="break-all font-display text-xl font-bold text-white">{selectedHost.email}</h3>
                    <p className="mt-1 text-xs text-slate-400">Account created {displayDate(selectedHost.createdAt)}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${selectedHost.profile?.status === 'paused' ? 'bg-rose-400/10 text-rose-200' : 'bg-emerald-400/10 text-emerald-200'}`}>
                    {selectedHost.profile?.deactivatedAt ? 'Deactivation pending' : selectedHost.profile?.status === 'paused' ? 'Paused' : 'Active'}
                  </span>
                </div>
                <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    ['Plan tier', selectedHost.planTier],
                    ['Hosting payment', selectedHost.stripeStatus],
                    ['Host code', selectedHost.profile?.setupCode || 'Not set'],
                    ['Organization', selectedHost.profile?.organizationType || 'Setup incomplete'],
                    ['Sports', selectedHost.activeSports.join(', ') || selectedHost.profile?.primarySport || 'Not set'],
                    ['Events / teams / players', `${selectedHost.eventCount} / ${selectedHost.teamCount} / ${selectedHost.playerCount}`],
                    ['Last login', displayDate(selectedHost.lastLoginAt)],
                    ['Last event activity', displayDate(selectedHost.lastActivityAt)],
                    ['Grace period ends', displayDate(selectedHost.profile?.gracePeriodEndsAt)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-white/5 bg-[#090D12] p-3">
                      <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</dt>
                      <dd className="mt-1 break-words text-sm font-semibold text-slate-200">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="space-y-4 rounded-xl border border-white/10 bg-[#111821] p-5">
                <h4 className="font-display text-lg font-bold text-white">Owner controls</h4>
                <button type="button" onClick={() => setHostControlsOpen(true)} className="min-h-10 rounded-lg border border-white/15 px-3 text-sm font-semibold text-white hover:bg-white/5">
                  Edit host controls
                </button>
                <div className="rounded-lg border border-rose-400/20 bg-rose-400/5 p-4">
                  <p className="text-sm font-semibold text-rose-100">Deactivate host access</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Remove this account from the host directory, stop hosting access, and preserve its leagues, events, and payment history.
                  </p>
                  <button
                    type="button"
                    disabled={busy !== ''}
                    onClick={() => setPendingAction({ kind: 'deactivate', host: selectedHost })}
                    className="mt-3 min-h-10 rounded-lg border border-rose-300/30 px-3 text-sm font-semibold text-rose-200 hover:bg-rose-400/10 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === `${selectedHost.userId}:deactivate`
                      ? 'Deactivating…'
                      : selectedHost.profile?.deactivatedAt
                        ? 'Retry deactivation'
                        : 'Remove host'}
                  </button>
                </div>
              </section>
              <section className="space-y-4 rounded-xl border border-white/10 bg-[#111821] p-5">
                <div>
                  <h4 className="font-display text-lg font-bold text-white">Change paid hosting plan</h4>
                  <p className="mt-1 text-xs text-slate-400">
                    Replaces the active Stripe plan and bills the monthly list price multiplied by the selected term. Stripe applies the change immediately and renews on that term.
                  </p>
                </div>
                {selectedHost.activeSubscription?.hasStripeSubscription ? (
                  <form
                    className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_auto]"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!selectedHost || !selectedPlanDraft || planAssignmentAmount === null) return;
                      setPendingAction({
                        kind: 'change-plan',
                        host: selectedHost,
                        plan: selectedPlanDraft,
                        termMonths: planTermDraft,
                        amountCad: planAssignmentAmount,
                      });
                    }}
                  >
                    <label className="text-xs text-slate-400">
                      Plan tier
                      <select
                        value={planTierDraft}
                        onChange={(event) => setPlanTierDraft(event.target.value as HostingPlan['id'])}
                        className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                      >
                        {hostingPlans.map((plan) => (
                          <option key={plan.id} value={plan.id}>{plan.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs text-slate-400">
                      Renewal term
                      <select
                        value={planTermDraft}
                        onChange={(event) => setPlanTermDraft(Number(event.target.value) as 4 | 8 | 12)}
                        className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
                      >
                        <option value={4}>4 months</option>
                        <option value={8}>8 months</option>
                        <option value={12}>1 year</option>
                      </select>
                    </label>
                    <button
                      type="submit"
                      disabled={busy !== '' || !selectedPlanDraft || planAssignmentAmount === null}
                      className="self-end min-h-10 rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy === `${selectedHost.userId}:plan` ? 'Updating…' : 'Update plan'}
                    </button>
                    <p className="text-xs text-slate-400 sm:col-span-3">
                      {planAssignmentAmount === null
                        ? 'The selected plan has no configured monthly price.'
                        : `Term charge: $${planAssignmentAmount.toFixed(2)} CAD. Any immediate Stripe proration is calculated by Stripe.`}
                    </p>
                  </form>
                ) : (
                  <p className="rounded-lg border border-white/5 bg-[#090D12] p-3 text-sm text-slate-400">
                    No active recurring Stripe subscription is available to replace. Complimentary passes and one-time season or promo access cannot be changed here.
                  </p>
                )}
              </section>
              <StandardModal
                open={hostControlsOpen}
                title="Edit host controls"
                description={`Manage access, invite code, and grace period for ${selectedHost.email}.`}
                size="wide"
                onClose={() => setHostControlsOpen(false)}
                footer={<div className="flex justify-end"><button type="button" onClick={() => setHostControlsOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Close</button></div>}
              >
              <section className="space-y-4">
                <div className="grid gap-3 md:grid-cols-[minmax(180px,1fr)_auto_auto]">
                  <label className="text-xs text-slate-400">Six-digit code override
                    <input
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      value={codeDraft[selectedHost.userId] || ''}
                      onChange={(event) => setCodeDraft((current) => ({
                        ...current,
                        [selectedHost.userId]: event.target.value.replace(/\D/g, '').slice(0, 6),
                      }))}
                      className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 font-mono tracking-widest text-white"
                    />
                  </label>
                  <button type="button" onClick={() => setCodeDraft((current) => ({ ...current, [selectedHost.userId]: newHostCode() }))} className="self-end min-h-10 rounded-lg border border-white/15 px-3 text-sm font-semibold text-white hover:bg-white/5">Generate</button>
                  <button type="button" disabled={busy !== '' || !/^\d{6}$/.test(codeDraft[selectedHost.userId] || '')} onClick={() => void saveControls(selectedHost, { code: codeDraft[selectedHost.userId] }, 'code')} className="self-end min-h-10 rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950 disabled:opacity-50">
                    {busy === `${selectedHost.userId}:code` ? 'Saving…' : 'Save code'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-4">
                  <button type="button" disabled={busy !== ''} onClick={() => void saveControls(selectedHost, { paused: selectedHost.profile?.status !== 'paused' }, 'pause')} className="min-h-10 rounded-lg border border-white/15 px-3 text-sm font-semibold text-white disabled:opacity-50">
                    {selectedHost.profile?.status === 'paused' ? 'Resume host access' : 'Pause host access'}
                  </button>
                  <label className="inline-flex min-h-10 items-center gap-2 text-sm text-slate-300">
                    <input type="checkbox" checked={Boolean(selectedHost.profile?.followUpRequired)} onChange={(event) => void saveControls(selectedHost, { followUpRequired: event.target.checked }, 'follow-up')} />
                    Flag for follow-up
                  </label>
                </div>
                <div className="grid gap-3 sm:grid-cols-[minmax(180px,240px)_auto]">
                  <label className="text-xs text-slate-400">Extend grace period (days from today)
                    <input type="number" min="0" max="365" value={graceDaysDraft[selectedHost.userId] || '0'} onChange={(event) => setGraceDaysDraft((current) => ({ ...current, [selectedHost.userId]: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white" />
                  </label>
                  <button type="button" disabled={busy !== ''} onClick={() => void saveControls(selectedHost, { gracePeriodDays: Number(graceDaysDraft[selectedHost.userId] || 0) }, 'grace')} className="self-end min-h-10 rounded-lg border border-white/15 px-4 text-sm font-semibold text-white disabled:opacity-50">Save grace period</button>
                </div>
                </section>
                </StandardModal>

              <section className="space-y-4 rounded-xl border border-white/10 bg-[#111821] p-5">
                <div>
                  <h4 className="font-display text-lg font-bold text-white">Perk ledger</h4>
                  <p className="mt-1 text-xs text-slate-400">Each pass or Stripe discount is an independent grant; revoking one does not remove another.</p>
                </div>
                <button type="button" onClick={() => setPerkModalOpen(true)} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950">
                  Add perk or discount
                </button>
                <StandardModal
                  open={perkModalOpen}
                  title="Grant host perk"
                  description="Issue an independent tier pass or monthly discount with an audit reason."
                  onClose={() => setPerkModalOpen(false)}
                  footer={<div className="flex justify-end"><button type="button" onClick={() => setPerkModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Close</button></div>}
                >
                <form onSubmit={grantPerk} className="grid gap-3 md:grid-cols-2">
                  <label className="text-xs text-slate-400">Perk type
                    <select value={perkType} onChange={(event) => setPerkType(event.target.value as typeof perkType)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white">
                      <option value="tier-pass">Tier pass</option><option value="discount">Monthly discount</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">{perkType === 'tier-pass' ? 'Pass duration' : 'Discount duration in months'}
                    {perkType === 'tier-pass' ? (
                      <select value={perkMonths} onChange={(event) => setPerkMonths(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white">
                        <option value="1">1 month</option><option value="4">4 months</option>
                      </select>
                    ) : (
                      <input type="number" min="1" max="120" step="1" required value={perkMonths} onChange={(event) => setPerkMonths(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white" />
                    )}
                  </label>
                  {perkType === 'discount' && (
                    <label className="text-xs text-slate-400">Discount percent
                      <input type="number" min="1" max="100" step="0.01" value={discountPercent} onChange={(event) => setDiscountPercent(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white" />
                    </label>
                  )}
                  <label className="text-xs text-slate-400 md:col-span-2">Source / reason note
                    <input required maxLength={250} value={perkReason} onChange={(event) => setPerkReason(event.target.value)} placeholder="Launch partner, school pilot, resolved issue…" className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white" />
                  </label>
                  <button type="submit" disabled={busy !== ''} className="min-h-10 justify-self-start rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950 disabled:opacity-50">
                    {busy === 'grant-perk' ? 'Adding…' : 'Add perk'}
                  </button>
                </form>
                </StandardModal>

                {selectedHost.perks.length === 0 ? (
                  <p className="rounded-lg border border-white/5 bg-[#090D12] p-3 text-sm text-slate-400">No perks have been issued.</p>
                ) : (
                  <ul className="space-y-2">
                    {selectedHost.perks.map((perk) => (
                      <li key={perk.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/5 bg-[#090D12] p-3">
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {perk.type === 'tier-pass'
                              ? `${perk.monthsGranted}-month tier pass`
                              : `${perk.discountPercent}% discount for ${perk.monthsGranted} months`}
                            {perk.revokedAt ? ' · Revoked' : ` · ${perk.monthsRemaining ?? perk.monthsGranted} months remaining`}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">{perk.reason} · Granted {displayDate(perk.createdAt)}{perk.grantedByUserId ? ` by ${perk.grantedByUserId}` : ''}</p>
                          {perk.revokedAt && <p className="mt-1 text-xs text-rose-300">Revoked {displayDate(perk.revokedAt)}{perk.revokedByUserId ? ` by ${perk.revokedByUserId}` : ''}{perk.revocationReason ? ` · ${perk.revocationReason}` : ''}</p>}
                        </div>
                        {!perk.revokedAt && (
                          <button type="button" disabled={busy !== ''} onClick={() => setPendingAction({ kind: 'revoke', host: selectedHost, perk })} className="min-h-9 rounded-lg border border-rose-400/30 px-3 text-xs font-semibold text-rose-200 disabled:opacity-50">
                            {busy === `revoke:${perk.id}` ? 'Revoking…' : 'Revoke'}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              {selectedHost.auditHistory && selectedHost.auditHistory.length > 0 && (
                <section className="space-y-3 rounded-xl border border-white/10 bg-[#111821] p-5">
                  <h4 className="font-display text-lg font-bold text-white">Super-Admin action history</h4>
                  <ul className="space-y-2">
                    {selectedHost.auditHistory.map((entry) => (
                      <li key={entry.id} className="rounded-lg border border-white/5 bg-[#090D12] p-3">
                        <p className="text-sm font-semibold text-slate-200">{entry.action}</p>
                        <p className="mt-1 text-xs text-slate-400">{entry.adminEmail} · {displayDate(entry.createdAt)}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
        </>
      )}
      <StandardModal
        open={pendingAction !== null}
        title={
          pendingAction?.kind === 'grant'
            ? 'Grant tier pass?'
            : pendingAction?.kind === 'revoke'
              ? 'Revoke host perk?'
              : pendingAction?.kind === 'change-plan'
                ? 'Change paid hosting plan?'
                : 'Deactivate host access?'
        }
        description={
          pendingAction?.kind === 'change-plan'
            ? 'This updates the existing Stripe subscription immediately and applies any due proration.'
            : pendingAction?.kind === 'deactivate'
              ? 'This is immediate and does not issue a refund. Hosted records remain in the platform.'
              : 'This action will be recorded in the host audit history.'
        }
        onClose={() => {
          if (!busy) setPendingAction(null);
        }}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy !== ''} onClick={() => setPendingAction(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() => void confirmPendingAction()}
              className={`min-h-10 rounded-lg px-4 text-xs font-bold disabled:opacity-50 ${
                pendingAction?.kind === 'grant' || pendingAction?.kind === 'change-plan'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-rose-500 text-white'
              }`}
            >
              {busy !== ''
                ? 'Working…'
                : pendingAction?.kind === 'grant'
                  ? 'Grant pass'
                  : pendingAction?.kind === 'revoke'
                    ? 'Revoke perk'
                    : pendingAction?.kind === 'change-plan'
                      ? 'Update plan'
                      : 'Deactivate host'}
            </button>
          </div>
        }
      >
        {pendingAction?.kind === 'grant' ? (
          <p className="text-sm text-slate-300">Grant a {pendingAction.months}-month tier pass to <strong className="text-white">{pendingAction.host.profile?.adminName || pendingAction.host.email}</strong>?</p>
        ) : pendingAction?.kind === 'revoke' ? (
          <p className="text-sm text-slate-300">Revoke <strong className="text-white">{pendingAction.perk.type === 'tier-pass' ? `${pendingAction.perk.monthsGranted}-month pass` : `${pendingAction.perk.discountPercent}% discount`}</strong> for <strong className="text-white">{pendingAction.host.profile?.adminName || pendingAction.host.email}</strong>?</p>
        ) : pendingAction?.kind === 'change-plan' ? (
          <div className="space-y-2 text-sm text-slate-300">
            <p>
              Change <strong className="text-white">{pendingAction.host.profile?.adminName || pendingAction.host.email}</strong> to{' '}
              <strong className="text-white">{pendingAction.plan.name}</strong>, billed at{' '}
              <strong className="text-white">${pendingAction.amountCad.toFixed(2)} CAD</strong> every{' '}
              <strong className="text-white">{pendingAction.termMonths} months</strong>.
            </p>
            <p className="text-xs text-slate-400">
              Stripe will invoice any immediate proration and then auto-renew at the selected term. If payment fails, no plan change is saved.
            </p>
          </div>
        ) : pendingAction?.kind === 'deactivate' ? (
          <div className="space-y-2 text-sm text-slate-300">
            <p>
              Deactivate <strong className="text-white">{pendingAction.host.profile?.adminName || pendingAction.host.email}</strong>?
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-400">
              <li>Cancel active and pending Stripe subscriptions immediately; no refund is issued.</li>
              <li>Revoke host access, active perks, and sign-in sessions.</li>
              <li>Preserve leagues, events, teams, players, payments, and audit history.</li>
              <li>The account will no longer appear in the active host directory.</li>
            </ul>
          </div>
        ) : null}
      </StandardModal>
    </section>
  );
};
