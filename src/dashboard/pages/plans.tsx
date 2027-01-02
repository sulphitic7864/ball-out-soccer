import { useEffect, useState, type FormEvent } from 'react';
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
  HostingAddon,
  HostingFeature,
  LinkLeagueOffering,
  PlatformFeeAddonOffer,
} from '../../types.ts';
import {
  DEFAULT_HOSTING_ADDONS,
  DEFAULT_LINK_LEAGUE_OFFERING,
  DEFAULT_PLATFORM_FEE_ADDON_OFFER,
} from '../../utils/hostingPlanTiers.ts';

import type { AdminDashboardPageScope } from '../useAdminDashboardState.tsx';

function dateTimeLocalValue(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function PlansPage({ scope }: { scope: AdminDashboardPageScope }) {
  const {
    account,
    db,
    Tag,
    onDatabaseUpdate,
    setStatusMsg,
    hostingPlansDraft,
    hostingFeaturesDraft,
    updateHostingPlan,
  } = scope;
  const [featureDrafts, setFeatureDrafts] = useState<HostingFeature[]>(hostingFeaturesDraft);
  const [addonDrafts, setAddonDrafts] = useState<HostingAddon[]>(
    db.hostingAddons?.length ? db.hostingAddons : DEFAULT_HOSTING_ADDONS
  );
  const [linkLeagueOfferingDraft, setLinkLeagueOfferingDraft] = useState<LinkLeagueOffering>(
    db.linkLeagueOffering || DEFAULT_LINK_LEAGUE_OFFERING
  );
  const [platformFeeAddonDraft, setPlatformFeeAddonDraft] = useState<PlatformFeeAddonOffer>(
    db.platformFeeAddonOffer || DEFAULT_PLATFORM_FEE_ADDON_OFFER
  );
  const [savingCatalog, setSavingCatalog] = useState(false);
  const [promoCodeDraft, setPromoCodeDraft] = useState('');
  const [promoDiscountDraft, setPromoDiscountDraft] = useState(10);
  const [promoMonthsDraft, setPromoMonthsDraft] = useState(1);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoStatus, setPromoStatus] = useState('');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const [pendingPromoChange, setPendingPromoChange] = useState<{ id: string; code: string; active: boolean } | null>(null);
  useEffect(() => {
    setFeatureDrafts(hostingFeaturesDraft);
    setAddonDrafts(db.hostingAddons?.length ? db.hostingAddons : DEFAULT_HOSTING_ADDONS);
    setLinkLeagueOfferingDraft(db.linkLeagueOffering || DEFAULT_LINK_LEAGUE_OFFERING);
    setPlatformFeeAddonDraft(db.platformFeeAddonOffer || DEFAULT_PLATFORM_FEE_ADDON_OFFER);
  }, [db.hostingAddons, db.linkLeagueOffering, db.platformFeeAddonOffer, hostingFeaturesDraft]);

  const updateFeatureDraft = (
    featureId: string,
    update: (feature: HostingFeature) => HostingFeature
  ) => {
    setFeatureDrafts((current) =>
      current.map((feature) => feature.id === featureId ? update(feature) : feature)
    );
  };
  const toggleFeaturePlan = (
    featureId: string,
    planId: HostingPlan['id'],
    included: boolean
  ) => {
    updateFeatureDraft(featureId, (feature) => ({
      ...feature,
      planIds: included
        ? Array.from(new Set([...feature.planIds, planId]))
        : feature.planIds.filter((id) => id !== planId),
    }));
  };
  const addFeatureDraft = () => {
    setFeatureDrafts((current) => [
      ...current,
      { id: `custom-${crypto.randomUUID()}`, title: '', description: '', planIds: [], standalonePriceCad: null },
    ]);
  };
  const removeFeatureDraft = (featureId: string) => {
    setFeatureDrafts((current) => current.filter((feature) => feature.id !== featureId));
  };

  const saveCatalog = async () => {
    if (featureDrafts.some((feature) =>
      !feature.title.trim() || (feature.id.startsWith('custom-') && !feature.description.trim())
    )) {
      setStatusMsg('Give every feature a name and describe each new feature before saving.');
      return;
    }
    setSavingCatalog(true);
    setStatusMsg('');
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to save organizer plans.');
      const response = await fetch('/api/admin/hosting-plans', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          plans: hostingPlansDraft,
          features: featureDrafts,
          addons: addonDrafts,
          linkLeagueOffering: linkLeagueOfferingDraft,
          platformFeeAddonOffer: platformFeeAddonDraft,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save organizer plans.');
      onDatabaseUpdate(data);
      setStatusMsg('Organizer plans, feature matrix, and add-ons saved.');
      setCatalogOpen(false);
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not save organizer plans.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const createPromo = async (event: FormEvent) => {
    event.preventDefault();
    setPromoBusy(true);
    setPromoStatus('');
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to issue promo codes.');
      const response = await fetch('/api/admin/hosting-promos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          code: promoCodeDraft,
          discountPercent: promoDiscountDraft,
          monthsGranted: promoMonthsDraft,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create the organizer promo code.');
      onDatabaseUpdate(data);
      setPromoCodeDraft('');
      setPromoOpen(false);
      setPromoStatus('Organizer promo code issued.');
    } catch (error) {
      setPromoStatus(error instanceof Error ? error.message : 'Could not create the organizer promo code.');
    } finally {
      setPromoBusy(false);
    }
  };

  const togglePromo = async (promoId: string, active: boolean) => {
    setPromoBusy(true);
    setPromoStatus('');
    try {
      const token = await account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to manage promo codes.');
      const response = await fetch(`/api/admin/hosting-promos/${promoId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ active }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update the organizer promo code.');
      onDatabaseUpdate(data);
    } catch (error) {
      setPromoStatus(error instanceof Error ? error.message : 'Could not update the organizer promo code.');
    } finally {
      setPromoBusy(false);
    }
  };
  return (
    <div className="space-y-6">
        <button
          type="button"
          onClick={() => setCatalogOpen(true)}
          className="min-h-11 rounded-lg border border-emerald-400/25 bg-[#111821] px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300 focus-visible:outline-offset-2"
        >
          Plans &amp; standalone perks
        </button>
        <scope.StandardModal
          open={catalogOpen}
          title="Organizer Plans & Pricing"
          description="Set plan pricing, choose which perks each plan includes, and set monthly per-league prices for perks that can be purchased alone."
          size="wide"
          onClose={() => setCatalogOpen(false)}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCatalogOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5">Close</button>
              <button type="button" disabled={savingCatalog} onClick={() => void saveCatalog()} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950 disabled:opacity-50">
                {savingCatalog ? 'Saving…' : 'Save plan catalog'}
              </button>
            </div>
          }
        >
        <section className="space-y-5">
    <div>
            <h2 className="font-display text-2xl font-bold text-white">Organizer Plans &amp; Pricing</h2>
            <p className="mt-1 text-sm text-slate-400">
              Configure the public CAD prices for each billing option. The season price is the 4-month base and scales with the selected 4-, 8-, or 12-month term.
            </p>
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            {hostingPlansDraft.map((plan) => (
              <article key={plan.id} className="space-y-4 rounded-xl border border-white/10 bg-[#090D12] p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-lg font-bold text-white">{plan.name}</h3>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={plan.active}
                      onChange={(event) => updateHostingPlan(plan.id, { active: event.target.checked })}
                    />
                    Public
                  </label>
                </div>
                <label className="block text-xs text-slate-400">
                  Plan name
                  <input
                    value={plan.name}
                    maxLength={80}
                    onChange={(event) => updateHostingPlan(plan.id, { name: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Description
                  <textarea
                    value={plan.description}
                    maxLength={500}
                    onChange={(event) => updateHostingPlan(plan.id, { description: event.target.value })}
                    rows={2}
                    className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['monthlyPriceCad', 'Monthly'],
                    ['perSeasonPriceCad', '4-month season base price'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-slate-400">
                      {label} CAD
                      <input
                        type="number"
                        min="0"
                        max="100000"
                        step="0.01"
                        value={plan[field] ?? ''}
                        onChange={(event) => {
                          const raw = event.target.value;
                          updateHostingPlan(plan.id, { [field]: raw === '' ? null : Number(raw) });
                        }}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                    </label>
                  ))}
                </div>
                <section className="space-y-3 rounded-lg border border-violet-300/15 bg-violet-300/5 p-3">
                  <div>
                    <h4 className="text-xs font-bold text-violet-100">Promo unlock</h4>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      Choose 1-24 months for both the paid purchase and free access terms. The automatic price scales from this plan&apos;s 4-month season price; an optional override replaces it.
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-xs text-slate-400">
                      Promo purchase term (months, 1-24)
                      <input
                        type="number"
                        min="1"
                        max="24"
                        step="1"
                        value={plan.promoPurchaseTermMonths || 4}
                        onChange={(event) =>
                          updateHostingPlan(plan.id, {
                            promoPurchaseTermMonths: Number(event.target.value),
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                    </label>
                    <label className="text-xs text-slate-400">
                      Promo price override CAD
                      <input
                        type="number"
                        min="0.01"
                        max="100000"
                        step="0.01"
                        value={plan.promoPriceCad ?? ''}
                        placeholder="Auto from season price"
                        onChange={(event) => {
                          const raw = event.target.value;
                          updateHostingPlan(plan.id, {
                            promoPriceCad: raw === '' ? null : Number(raw),
                          });
                        }}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                    </label>
                    <label className="text-xs text-slate-400">
                      Free unlock plan
                      <select
                        value={plan.promoTargetPlanId || ''}
                        onChange={(event) =>
                          updateHostingPlan(plan.id, {
                            promoTargetPlanId: event.target.value
                              ? event.target.value as HostingPlan['id']
                              : null,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      >
                        <option value="">Not configured</option>
                        {hostingPlansDraft
                          .filter((target) =>
                            target.id !== plan.id &&
                            (target.active || target.id === plan.promoTargetPlanId)
                          )
                          .map((target) => (
                            <option key={target.id} value={target.id}>{target.name}</option>
                          ))}
                      </select>
                    </label>
                    <label className="text-xs text-slate-400 sm:col-span-2">
                      Access term (months, 1-24)
                      <input
                        type="number"
                        min="1"
                        max="24"
                        step="1"
                        value={plan.promoTermMonths || 4}
                        onChange={(event) =>
                          updateHostingPlan(plan.id, {
                            promoTermMonths: Number(event.target.value),
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white sm:max-w-44"
                      />
                    </label>
                    <label className="text-xs text-slate-400 sm:col-span-2">
                      Promo ends (optional)
                      <input
                        type="datetime-local"
                        value={dateTimeLocalValue(plan.promoEndsAt)}
                        onChange={(event) => {
                          const value = event.target.value;
                          updateHostingPlan(plan.id, {
                            promoEndsAt: value ? new Date(value).toISOString() : null,
                          });
                        }}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                      <span className="mt-1 block">The public offer shows a countdown and checkout closes at this time.</span>
                    </label>
                  </div>
                </section>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['maxEvents', 'Active events'],
                    ['maxTeams', 'Teams'],
                    ['maxPlayers', 'Players'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-slate-400">
                      {label}
                      <input
                        type="number"
                        min="0"
                        max={10000}
                        value={plan[field] ?? ''}
                        placeholder="Unlimited"
                        onChange={(event) => {
                          const raw = event.target.value;
                          updateHostingPlan(plan.id, { [field]: raw === '' ? null : Number(raw) });
                        }}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                    </label>
                  ))}
                  <div className="rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-xs text-slate-400">
                    UI layouts unlocked
                    <strong className="mt-1 block text-sm text-white">
                      {featureDrafts.filter((feature) =>
                        feature.id.startsWith('layout-') && feature.planIds.includes(plan.id)
                      ).length} of 10
                    </strong>
                  </div>
                </div>
                <label className="block text-xs text-slate-400">
                  Registration platform fee (%)
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={plan.platformFeePercent ?? ''}
                    onChange={(event) => {
                      const raw = event.target.value;
                      const platformFeePercent = raw === '' ? 0 : Number(raw);
                      updateHostingPlan(plan.id, {
                        platformFeePercent,
                        platformFee: `${platformFeePercent}%`,
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Annual perk
                  <input
                    value={plan.annualPerk || ''}
                    maxLength={160}
                    onChange={(event) => updateHostingPlan(plan.id, { annualPerk: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
              </article>
            ))}
          </div>
          <section className="space-y-4 rounded-xl border border-amber-300/20 bg-amber-300/5 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white">No Percentage Fee Add-on</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Hosts pay this monthly subscription to waive the tier registration percentage while it is active.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={platformFeeAddonDraft.active}
                  onChange={(event) =>
                    setPlatformFeeAddonDraft((current) => ({ ...current, active: event.target.checked }))
                  }
                />
                Offer enabled
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-xs text-slate-400">
                Offer title
                <input
                  value={platformFeeAddonDraft.title}
                  maxLength={100}
                  onChange={(event) =>
                    setPlatformFeeAddonDraft((current) => ({ ...current, title: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-slate-400">
                Monthly price CAD
                <input
                  type="number"
                  min="0.01"
                  max="10000"
                  step="0.01"
                  value={platformFeeAddonDraft.monthlyPriceCad || ''}
                  onChange={(event) =>
                    setPlatformFeeAddonDraft((current) => ({
                      ...current,
                      monthlyPriceCad: event.target.value === '' ? 0 : Number(event.target.value),
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-slate-400 md:col-span-2">
                Description
                <textarea
                  value={platformFeeAddonDraft.description}
                  maxLength={500}
                  rows={2}
                  onChange={(event) =>
                    setPlatformFeeAddonDraft((current) => ({ ...current, description: event.target.value }))
                  }
                  className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                />
              </label>
              {platformFeeAddonDraft.active && platformFeeAddonDraft.monthlyPriceCad <= 0 && (
                <p className="text-xs text-amber-200 md:col-span-2">Set a price greater than $0 before saving an enabled offer.</p>
              )}
            </div>
          </section>
          <section className="space-y-4 rounded-xl border border-emerald-400/30 bg-[#111821] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white">Link Your League</h3>
                <p className="mt-1 text-sm text-slate-300">
                  Offer Link Your League as a standalone monthly subscription or a paid add-on for any hosting plan. It is not included in a plan.
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold text-white">
                <input
                  type="checkbox"
                  checked={linkLeagueOfferingDraft.active}
                  onChange={(event) =>
                    setLinkLeagueOfferingDraft((current) => ({ ...current, active: event.target.checked }))
                  }
                />
                Offer enabled
              </label>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm font-medium text-slate-200">
                Public offer title
                <input
                  value={linkLeagueOfferingDraft.title}
                  maxLength={100}
                  onChange={(event) =>
                    setLinkLeagueOfferingDraft((current) => ({ ...current, title: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                />
              </label>
              <label className="text-sm font-medium text-slate-200">
                Monthly price CAD (per league)
                <input
                  type="number"
                  min="0.01"
                  max="10000"
                  step="0.01"
                  value={linkLeagueOfferingDraft.priceCad}
                  onChange={(event) =>
                    setLinkLeagueOfferingDraft((current) => ({ ...current, priceCad: Number(event.target.value) }))
                  }
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                />
              </label>
              <label className="text-sm font-medium text-slate-200 md:col-span-2">
                Description
                <textarea
                  value={linkLeagueOfferingDraft.description}
                  maxLength={500}
                  rows={2}
                  onChange={(event) =>
                    setLinkLeagueOfferingDraft((current) => ({ ...current, description: event.target.value }))
                  }
                  className="mt-1 w-full resize-y rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                />
              </label>
              <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-white md:col-span-2">
                <input
                  type="checkbox"
                  checked={linkLeagueOfferingDraft.public}
                  onChange={(event) =>
                    setLinkLeagueOfferingDraft((current) => ({ ...current, public: event.target.checked }))
                  }
                />
                Show offer on public Plans &amp; Pricing
                {!linkLeagueOfferingDraft.public && <span className="text-sm font-normal text-slate-300">Hosts can still buy it from their organizer portal.</span>}
              </label>
            </div>
          </section>
          <section className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-display text-xl font-bold text-white">Plan perks and standalone add-ons</h3>
                <p className="text-sm text-slate-400">
                  Add perks, choose plans that include each one, or set a standalone monthly price per league. Link Your League is purchased separately through its offer above.
                </p>
              </div>
              <button
                type="button"
                onClick={addFeatureDraft}
                className="min-h-10 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-4 text-sm font-semibold text-emerald-200 hover:bg-emerald-400/20"
              >
                + Add feature
              </button>
            </div>
            {featureDrafts.length > 0 ? (
            <>
            <div className="hidden overflow-x-auto rounded-xl border border-white/10 md:block">
              <table className="w-full min-w-[840px] text-left text-sm">
                <thead className="bg-[#090D12] text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Feature</th>
                    {hostingPlansDraft.map((plan) => (
                      <th key={plan.id} className="px-4 py-3 text-center">{plan.name}</th>
                    ))}
                    <th className="px-4 py-3">Standalone / month</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {featureDrafts.map((feature) => (
                    <tr key={feature.id}>
                      <td className="min-w-64 space-y-2 px-4 py-3">
                        <input
                          value={feature.title}
                          maxLength={120}
                          placeholder="Feature name"
                          aria-label={`${feature.id} feature title`}
                          onChange={(event) =>
                            updateFeatureDraft(feature.id, (entry) => ({
                              ...entry,
                              title: event.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-1.5 text-xs font-semibold text-white"
                        />
                        <textarea
                          value={feature.description}
                          maxLength={500}
                          placeholder="Explain what this feature includes"
                          rows={2}
                          aria-label={`${feature.id} feature description`}
                          onChange={(event) =>
                            updateFeatureDraft(feature.id, (entry) => ({
                              ...entry,
                              description: event.target.value,
                            }))
                          }
                          className="w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-2 py-1.5 text-xs text-slate-300"
                        />
                        {feature.id.startsWith('custom-') && (
                          <button
                            type="button"
                            onClick={() => removeFeatureDraft(feature.id)}
                            className="text-xs font-medium text-rose-300 hover:text-rose-200"
                          >
                            Remove feature
                          </button>
                        )}
                      </td>
                      {hostingPlansDraft.map((plan) => (
                        <td key={plan.id} className="px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={feature.planIds.includes(plan.id)}
                            disabled={feature.id === 'link-your-league'}
                            onChange={(event) =>
                              toggleFeaturePlan(feature.id, plan.id, event.target.checked)
                            }
                            className="h-4 w-4 accent-emerald-500 disabled:opacity-50"
                            aria-label={`${feature.title} included in ${plan.name}`}
                          />
                        </td>
                      ))}
                      <td className="px-4 py-3">
                        <label className="block text-xs text-slate-400">
                          CAD per league
                          <input
                            type="number"
                            min="0"
                            max="10000"
                            step="0.01"
                            value={feature.id === 'link-your-league' ? '' : feature.standalonePriceCad ?? ''}
                            disabled={feature.id === 'link-your-league'}
                            onChange={(event) =>
                              updateFeatureDraft(feature.id, (entry) => ({
                                ...entry,
                                standalonePriceCad: event.target.value === '' ? null : Number(event.target.value),
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-1.5 text-xs text-white"
                            aria-label={`${feature.title || feature.id} standalone monthly price in CAD`}
                          />
                        </label>
                        {feature.id === 'link-your-league' && (
                          <p className="mt-1 text-[10px] text-slate-500">Use the separate Link Your League offer above.</p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-3 md:hidden">
              {featureDrafts.map((feature) => (
                <article key={feature.id} className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-3">
                  <label className="block text-xs text-slate-400">
                    Feature
                    <input
                      value={feature.title}
                      maxLength={120}
                      placeholder="Feature name"
                      aria-label={`${feature.id} feature title`}
                      onChange={(event) =>
                        updateFeatureDraft(feature.id, (entry) => ({
                          ...entry,
                          title: event.target.value,
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm font-semibold text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Description
                    <textarea
                      value={feature.description}
                      maxLength={500}
                      placeholder="Explain what this feature includes"
                      rows={2}
                      aria-label={`${feature.id} feature description`}
                      onChange={(event) =>
                        updateFeatureDraft(feature.id, (entry) => ({
                          ...entry,
                          description: event.target.value,
                        }))
                      }
                      className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-slate-300"
                    />
                  </label>
                  {feature.id.startsWith('custom-') && (
                    <button
                      type="button"
                      onClick={() => removeFeatureDraft(feature.id)}
                      className="text-xs font-medium text-rose-300 hover:text-rose-200"
                    >
                      Remove feature
                    </button>
                  )}
                  <fieldset>
                    <legend className="mb-2 text-xs font-semibold text-slate-300">Included in</legend>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {hostingPlansDraft.map((plan) => (
                        <label key={plan.id} className="flex min-h-10 items-center gap-2 rounded-lg border border-white/10 bg-[#111821] px-3 text-xs text-slate-200">
                          <input
                            type="checkbox"
                            checked={feature.planIds.includes(plan.id)}
                            disabled={feature.id === 'link-your-league'}
                            onChange={(event) =>
                              toggleFeaturePlan(feature.id, plan.id, event.target.checked)
                            }
                            className="h-4 w-4 accent-emerald-500 disabled:opacity-50"
                          />
                          {plan.name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <label className="block text-xs text-slate-400">
                    Standalone monthly price (CAD per league; blank or $0 disables)
                    <input
                      type="number"
                      min="0"
                      max="10000"
                      step="0.01"
                      value={feature.id === 'link-your-league' ? '' : feature.standalonePriceCad ?? ''}
                      disabled={feature.id === 'link-your-league'}
                      onChange={(event) =>
                        updateFeatureDraft(feature.id, (entry) => ({
                          ...entry,
                          standalonePriceCad: event.target.value === '' ? null : Number(event.target.value),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                      aria-label={`${feature.title || feature.id} standalone monthly price in CAD`}
                    />
                    {feature.id === 'link-your-league' && (
                      <span className="mt-1 block text-[10px] text-slate-500">Use the separate Link Your League offer above.</span>
                    )}
                  </label>
                </article>
              ))}
            </div>
            </>
            ) : (
              <p className="rounded-lg border border-dashed border-white/15 p-4 text-sm text-slate-400">
                No features yet. Add a feature to include it in your plans.
              </p>
            )}
          </section>
          <section className="space-y-4 rounded-xl border border-white/10 bg-[#090D12] p-4">
            <div>
              <h3 className="font-display text-lg font-bold text-white">Optional add-ons</h3>
              <p className="mt-1 text-xs text-slate-400">Edit the public title, description, and price/quote label.</p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {addonDrafts.map((addon) => (
                <article key={addon.id} className="space-y-2 rounded-lg border border-white/10 bg-[#111821] p-3">
                  <label className="block text-xs text-slate-400">
                    Add-on title
                    <input
                      value={addon.title}
                      maxLength={100}
                      onChange={(event) =>
                        setAddonDrafts((current) =>
                          current.map((entry) => entry.id === addon.id ? { ...entry, title: event.target.value } : entry)
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Add-on description
                    <textarea
                      value={addon.description}
                      maxLength={300}
                      rows={2}
                      onChange={(event) =>
                        setAddonDrafts((current) =>
                          current.map((entry) => entry.id === addon.id ? { ...entry, description: event.target.value } : entry)
                        )
                      }
                      className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Price or quote label
                    <input
                      value={addon.priceLabel}
                      maxLength={80}
                      onChange={(event) =>
                        setAddonDrafts((current) =>
                          current.map((entry) => entry.id === addon.id ? { ...entry, priceLabel: event.target.value } : entry)
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white"
                    />
                  </label>
                </article>
              ))}
            </div>
          </section>
        </section>
        </scope.StandardModal>
        <section className="relative overflow-hidden rounded-2xl border border-violet-300/15 bg-gradient-to-br from-[#171b27] via-[#111821] to-[#0c1118] p-5 sm:p-6">
          <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 h-52 w-52 rounded-full bg-violet-400/10 blur-3xl" />
          <div className="relative space-y-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-violet-300/20 bg-violet-300/10">
                <Tag className="h-5 w-5 text-violet-200" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-bold text-white sm:text-2xl">Organizer promo codes</h2>
                  <span className="rounded-full border border-violet-300/20 bg-violet-300/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-violet-200">
                    Monthly billing
                  </span>
                </div>
                <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
                  One-time host redemptions with a fixed discount period. Promo codes cannot stack with another host discount.
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setPromoOpen(true)} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2">
              <Tag className="h-4 w-4" />
              Issue promo code
            </button>
          </div>
          <scope.StandardModal
            open={promoOpen}
            title="Issue Organizer Promo Code"
            description="Create a code for a fixed discount period."
            onClose={() => setPromoOpen(false)}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPromoOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button>
                <button type="submit" form="organizer-promo-form" disabled={promoBusy} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">
                  {promoBusy ? 'Issuing…' : 'Issue code'}
                </button>
              </div>
            }
          >
          <form id="organizer-promo-form" onSubmit={(event) => void createPromo(event)} className="grid gap-3 md:grid-cols-3">
            <label className="text-xs text-slate-400">
              Promo code
              <input
                required
                minLength={3}
                maxLength={32}
                pattern="[A-Za-z0-9_-]{3,32}"
                value={promoCodeDraft}
                onChange={(event) => setPromoCodeDraft(event.target.value.toUpperCase())}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 font-mono text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Discount %
              <input
                type="number"
                min="1"
                max="100"
                value={promoDiscountDraft}
                onChange={(event) => setPromoDiscountDraft(Number(event.target.value))}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Months
              <input
                type="number"
                min="1"
                max="24"
                value={promoMonthsDraft}
                onChange={(event) => setPromoMonthsDraft(Number(event.target.value))}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 text-sm text-white"
              />
            </label>
          </form>
          </scope.StandardModal>
          {promoStatus && <p role="status" className="text-xs text-slate-300">{promoStatus}</p>}
          {(db.hostingPromoCodes || []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-black/15 px-4 py-8 text-center">
                <Tag className="mx-auto h-6 w-6 text-slate-500" />
                <p className="mt-2 text-sm font-semibold text-slate-300">No organizer promos yet</p>
                <p className="mt-1 text-xs text-slate-500">Issue a code to offer hosts a time-limited monthly discount.</p>
              </div>
          ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {(db.hostingPromoCodes || []).map((promo) => (
                  <article key={promo.id} className="rounded-xl border border-white/10 bg-black/20 p-4 transition-colors hover:border-white/20">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-base font-bold tracking-wide text-white">{promo.code}</p>
                        <p className="mt-1 text-xs text-slate-400">
                          {promo.discountPercent}% off for {promo.monthsGranted} {promo.monthsGranted === 1 ? 'month' : 'months'}
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                        promo.active ? 'bg-[#12372B] text-emerald-200' : 'bg-white/10 text-slate-400'
                      }`}>
                        {promo.active ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                      <p className="text-xs text-slate-400">
                        <span className="font-mono-num font-semibold text-slate-200">{promo.redeemedByUserIds.length}</span> host redemptions
                      </p>
                      <button
                        type="button"
                        disabled={promoBusy}
                        onClick={() => setPendingPromoChange({ id: promo.id, code: promo.code, active: !promo.active })}
                        className={`min-h-9 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          promo.active
                            ? 'border-rose-300/20 text-rose-200 hover:bg-rose-400/10'
                            : 'border-emerald-300/20 text-emerald-200 hover:bg-slate-700'
                        }`}
                      >
                        {promo.active ? 'Pause code' : 'Activate code'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
          )}
          </div>
        </section>
        <scope.StandardModal
          open={pendingPromoChange !== null}
          title={pendingPromoChange?.active ? 'Activate promo code?' : 'Pause promo code?'}
          description="Confirm this promo-code status change."
          onClose={() => setPendingPromoChange(null)}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPendingPromoChange(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button>
              <button type="button" disabled={promoBusy} onClick={() => {
                if (!pendingPromoChange) return;
                void togglePromo(pendingPromoChange.id, pendingPromoChange.active).then(() => setPendingPromoChange(null));
              }} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">
                {promoBusy ? 'Saving…' : pendingPromoChange?.active ? 'Activate' : 'Pause'}
              </button>
            </div>
          }
        >
          {pendingPromoChange && <p className="text-sm text-slate-300">{pendingPromoChange.active ? 'Activate' : 'Pause'} <strong className="text-white">{pendingPromoChange.code}</strong>?</p>}
        </scope.StandardModal>
    </div>
  );
}
