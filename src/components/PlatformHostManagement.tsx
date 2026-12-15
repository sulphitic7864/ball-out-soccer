import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import type { HostPerk, HostSetupProfile } from '../types.ts';

interface HostRow {
  userId: string;
  email: string;
  createdAt: string;
  profile?: HostSetupProfile;
  perks: Array<HostPerk & { monthsRemaining?: number }>;
  planTier: string;
  stripeStatus: string;
  teamCount: number;
  playerCount: number;
  eventCount: number;
  activeSports: string[];
  lastLoginAt?: string;
  lastActivityAt?: string;
}

interface HostsResult {
  hosts?: HostRow[];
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
  const [selectedUserId, setSelectedUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [codeDraft, setCodeDraft] = useState<Record<string, string>>({});
  const [graceDaysDraft, setGraceDaysDraft] = useState<Record<string, string>>({});
  const [perkType, setPerkType] = useState<'tier-pass' | 'discount'>('tier-pass');
  const [perkMonths, setPerkMonths] = useState('1');
  const [discountPercent, setDiscountPercent] = useState('10');
  const [perkReason, setPerkReason] = useState('');

  const selectedHost = useMemo(
    () => hosts.find((host) => host.userId === selectedUserId),
    [hosts, selectedUserId]
  );

  const loadHosts = useCallback(async () => {
    const token = await auth.getToken();
    if (!token) throw new Error('Sign in with the platform-owner account to manage hosts.');
    const response = await fetch('/api/admin/hosts', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await responseJson<HostsResult>(response);
    const nextHosts = result.hosts || [];
    setHosts(nextHosts);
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
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not grant host perk.');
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

  return (
    <section className="space-y-5">
      <header>
        <h2 className="font-display text-2xl font-bold text-white">Platform Host Accounts</h2>
        <p className="mt-1 max-w-4xl text-sm text-slate-400">
          Review organizer health, reset host codes, manage access, and issue independently revocable perks.
        </p>
      </header>

      {status && (
        <p role="status" className="rounded-lg border border-white/10 bg-[#111821] px-4 py-3 text-sm text-slate-200">
          {status}
        </p>
      )}
      {loading ? (
        <div className="rounded-xl border border-white/10 bg-[#111821] p-5 text-sm text-slate-400">Loading verified host accounts…</div>
      ) : hosts.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#111821] p-5 text-sm text-slate-400">No verified organizer accounts yet.</div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(260px,0.8fr)_minmax(0,2fr)]">
          <nav aria-label="Host accounts" className="space-y-2">
            {hosts.map((host) => (
              <button
                key={host.userId}
                type="button"
                onClick={() => setSelectedUserId(host.userId)}
                aria-pressed={selectedUserId === host.userId}
                className={`w-full rounded-xl border p-4 text-left ${selectedUserId === host.userId ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-white/10 bg-[#111821] hover:bg-white/5'}`}
              >
                <span className="block break-all text-sm font-bold text-white">{host.email}</span>
                <span className="mt-1 block text-xs text-slate-400">{host.profile?.status === 'paused' ? 'Paused' : host.planTier} · {host.stripeStatus}</span>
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
                    {selectedHost.profile?.status === 'paused' ? 'Paused' : 'Active'}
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

              <section className="space-y-4 rounded-xl border border-white/10 bg-[#111821] p-5">
                <div>
                  <h4 className="font-display text-lg font-bold text-white">Perk ledger</h4>
                  <p className="mt-1 text-xs text-slate-400">Each pass or Stripe discount is an independent grant; revoking one does not remove another.</p>
                </div>
                <form onSubmit={grantPerk} className="grid gap-3 md:grid-cols-2">
                  <label className="text-xs text-slate-400">Perk type
                    <select value={perkType} onChange={(event) => setPerkType(event.target.value as typeof perkType)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white">
                      <option value="tier-pass">Tier pass</option><option value="discount">Monthly discount</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">{perkType === 'tier-pass' ? 'Pass duration' : 'Discount duration'}
                    <select value={perkMonths} onChange={(event) => setPerkMonths(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white">
                      {perkType === 'tier-pass'
                        ? <><option value="1">1 month</option><option value="4">4 months</option></>
                        : Array.from({ length: 24 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} months</option>)}
                    </select>
                  </label>
                  {perkType === 'discount' && (
                    <label className="text-xs text-slate-400">Discount percent
                      <input type="number" min="1" max="100" value={discountPercent} onChange={(event) => setDiscountPercent(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white" />
                    </label>
                  )}
                  <label className="text-xs text-slate-400 md:col-span-2">Source / reason note
                    <input required maxLength={250} value={perkReason} onChange={(event) => setPerkReason(event.target.value)} placeholder="Launch partner, school pilot, resolved issue…" className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-white" />
                  </label>
                  <button type="submit" disabled={busy !== ''} className="min-h-10 justify-self-start rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950 disabled:opacity-50">
                    {busy === 'grant-perk' ? 'Adding…' : 'Add perk'}
                  </button>
                </form>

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
                          <p className="mt-1 text-xs text-slate-400">{perk.reason} · Granted {displayDate(perk.createdAt)}</p>
                        </div>
                        {!perk.revokedAt && (
                          <button type="button" disabled={busy !== ''} onClick={() => void revokePerk(perk)} className="min-h-9 rounded-lg border border-rose-400/30 px-3 text-xs font-semibold text-rose-200 disabled:opacity-50">
                            {busy === `revoke:${perk.id}` ? 'Revoking…' : 'Revoke'}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
