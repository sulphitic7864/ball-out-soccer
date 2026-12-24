import React, { useState } from 'react';
import { Check, PackageCheck, Sparkles, Trophy } from 'lucide-react';
import type { HostingAddon, HostingFeature, HostingPlan } from '../types.ts';
import {
  DEFAULT_HOSTING_ADDONS,
  DEFAULT_HOSTING_FEATURES,
  DEFAULT_HOSTING_PLANS,
  HOSTING_PLAN_TIER_DETAILS,
} from '../utils/hostingPlanTiers.ts';

type BillingCycle = 'monthly' | 'season' | 'event';

interface PlansPageProps {
  plans: HostingPlan[];
  hostingFeatures?: HostingFeature[];
  hostingAddons?: HostingAddon[];
  onHostSignUp: () => void;
}

export const PlansPage: React.FC<PlansPageProps> = ({
  plans,
  hostingFeatures = DEFAULT_HOSTING_FEATURES,
  hostingAddons = DEFAULT_HOSTING_ADDONS,
  onHostSignUp,
}) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [analyticsStatus, setAnalyticsStatus] = useState('');
  const activePlans = plans.filter((plan) => plan.active);
  const recordActivity = async (
    type: 'plan_selected' | 'billing_cycle_changed',
    planId: HostingPlan['id'],
    cycle: BillingCycle = billingCycle
  ) => {
    try {
      let anonymousId = window.sessionStorage.getItem('hosting-analytics-id');
      if (!anonymousId) {
        anonymousId = window.crypto.randomUUID();
        window.sessionStorage.setItem('hosting-analytics-id', anonymousId);
      }
      const response = await fetch('/api/hosting/analytics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, planId, billingCycle: cycle, anonymousId }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'Could not record plan activity.');
      }
      setAnalyticsStatus('');
    } catch (error) {
      setAnalyticsStatus(error instanceof Error ? error.message : 'Could not record plan activity.');
    }
  };
  const priceField = ({
    monthly: 'monthlyPriceCad',
    season: 'perSeasonPriceCad',
    event: 'perEventPriceCad',
  } as const)[billingCycle];

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6">
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Organizer plans</p>
        <h1 className="mt-3 font-display text-4xl font-extrabold text-white sm:text-5xl">
          Choose a plan that fits your season
        </h1>
        <p className="mt-4 text-slate-300">
          Compare organizer tools across three tiers. All prices are in CAD; per-season or event access
          covers up to four months.
        </p>
        <div className="mt-7 inline-grid grid-cols-3 rounded-xl border border-white/10 bg-[#111821] p-1">
          {([
            ['monthly', 'Monthly'],
            ['season', 'Per season'],
            ['event', 'Per event'],
          ] as const).map(([cycle, label]) => (
            <button
              key={cycle}
              type="button"
              aria-pressed={billingCycle === cycle}
              onClick={() => {
                setBillingCycle(cycle);
                void recordActivity('billing_cycle_changed', activePlans[0]?.id || 'starter', cycle);
              }}
              className={`min-h-10 rounded-lg px-2 text-xs font-semibold sm:px-4 sm:text-sm ${
                billingCycle === cycle ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {analyticsStatus && <p role="status" className="mt-2 text-xs text-amber-200">{analyticsStatus}</p>}
      </header>
      <section className="mt-10 grid gap-5 lg:grid-cols-3">
        {activePlans.map((plan) => {
          const defaultPlan = DEFAULT_HOSTING_PLANS.find((entry) => entry.id === plan.id);
          const configuredPrice = plan[priceField];
          const price =
            configuredPrice === undefined ? defaultPlan?.[priceField] ?? null : configuredPrice;
          const displayName = plan.name;
          const editableDetails = {
            maxEvents: plan.maxEvents ?? HOSTING_PLAN_TIER_DETAILS[plan.id].maxEvents,
            maxTeams: plan.maxTeams ?? HOSTING_PLAN_TIER_DETAILS[plan.id].maxTeams,
            maxPlayers: plan.maxPlayers ?? HOSTING_PLAN_TIER_DETAILS[plan.id].maxPlayers,
            platformFee: plan.platformFee || HOSTING_PLAN_TIER_DETAILS[plan.id].platformFee,
            uiLayouts: plan.uiLayouts ?? HOSTING_PLAN_TIER_DETAILS[plan.id].uiLayouts,
            annualPerk: plan.annualPerk || HOSTING_PLAN_TIER_DETAILS[plan.id].annualPerk,
          };
          return (
            <article key={plan.id} className="flex flex-col rounded-2xl border border-white/10 bg-[#111821] p-6">
              <h2 className="font-display text-2xl font-bold text-white">{displayName}</h2>
              <p className="mt-2 min-h-10 text-sm text-slate-400">{plan.description}</p>
              <p className="mt-5 text-3xl font-extrabold text-white">
                {price === null ? 'Contact us' : `$${price.toFixed(2)}`}
                {price !== null && (
                  <span className="ml-1 text-sm font-medium text-slate-400">
                    CAD / {billingCycle === 'monthly' ? 'month' : billingCycle}
                  </span>
                )}
              </p>
              <dl className="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs">
                <div className="flex justify-between gap-3 text-slate-300">
                  <dt>Event capacity</dt>
                  <dd className="text-right">
                    {editableDetails.maxEvents ?? 'Unlimited'} events
                  </dd>
                </div>
                <div className="flex justify-between gap-3 text-slate-300">
                  <dt>Teams / players</dt>
                  <dd className="text-right">
                    {editableDetails.maxTeams === null
                      ? 'Unlimited'
                      : `${editableDetails.maxTeams} teams / ${editableDetails.maxPlayers ?? 'Unlimited'} players`}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 text-slate-300">
                  <dt>Platform fee</dt>
                  <dd>{editableDetails.platformFee}</dd>
                </div>
                <div className="flex justify-between gap-3 text-slate-300">
                  <dt>UI layouts</dt>
                  <dd>{editableDetails.uiLayouts}</dd>
                </div>
                <div className="flex justify-between gap-3 text-slate-300">
                  <dt>Annual perk</dt>
                  <dd className="text-right">{editableDetails.annualPerk}</dd>
                </div>
              </dl>
              <ul className="mt-6 flex-1 space-y-3 border-t border-white/10 pt-5">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex gap-2 text-sm text-slate-300">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                    {feature}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={async () => {
                  await recordActivity('plan_selected', plan.id);
                  onHostSignUp();
                }}
                className="mt-7 min-h-11 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                Get started
              </button>
            </article>
          );
        })}
      </section>
      <section className="mt-8" aria-labelledby="plans-faq-title">
        <h2 id="plans-faq-title" className="font-display text-2xl font-bold text-white">
          Plans &amp; Pricing FAQ
        </h2>
        <div className="mt-4 grid gap-2 md:grid-cols-2">
          {[
            ['Which billing cycles are available?', 'Choose a monthly subscription, a per-season payment, or a per-event payment. Season and event access lasts up to four months. Prices are shown in CAD.'],
            ['How do upgrades and downgrades work?', 'Contact support to arrange a plan change. Active plans are not changed automatically when you select another plan.'],
            ['What is the refund policy?', 'Contact support with your account and payment details. Refund requests are reviewed by support; a refund is not guaranteed.'],
            ['Are taxes and CAD invoices available?', 'Checkout is billed in CAD. Contact support for tax and invoice questions; this page does not promise a particular tax treatment or invoice format.'],
          ].map(([question, answer]) => (
            <details key={question} className="rounded-xl border border-white/10 bg-[#111821] p-4">
              <summary className="cursor-pointer text-sm font-semibold text-white">{question}</summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">{answer}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="mt-12 border-t border-white/10 pt-10">
        <header className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Optional add-ons</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold text-white">Extend your league experience</h2>
          <p className="mt-3 text-sm text-slate-400">
            Add-on availability and pricing depend on sport and event needs. Contact the platform team for a quote.
          </p>
        </header>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {hostingAddons.map((addon, index) => {
            const icons = [PackageCheck, Sparkles, Check, Trophy];
            const Icon = icons[index % icons.length];
            return (
              <article key={addon.id} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                <Icon className="h-5 w-5 text-emerald-300" />
                <h3 className="mt-3 font-display text-lg font-bold text-white">{addon.title}</h3>
                <p className="mt-1 text-sm text-slate-400">{addon.description}</p>
                <p className="mt-3 text-xs font-semibold text-emerald-200">{addon.priceLabel}</p>
              </article>
            );
          })}
        </div>
        <div className="mt-5 text-center">
          <a
            href="mailto:lifeis2fresh@gmail.com?subject=Ball%20Out%20Soccer%20add-on%20pricing"
            className="inline-flex min-h-10 items-center rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/5"
          >
            Request add-on pricing
          </a>
        </div>
      </section>
      <section className="mt-10 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
        <h2 className="font-display text-2xl font-bold text-white">Hosting billing &amp; discounts</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <p className="rounded-xl border border-white/10 bg-[#090D12] p-4 text-sm leading-relaxed text-slate-300">
            Super-Admin may grant a 1- or 4-month complimentary pass, or a monthly percentage discount for a set number of months. Passes provide access; discounts apply automatically to eligible monthly checkout.
          </p>
          <p className="rounded-xl border border-white/10 bg-[#090D12] p-4 text-sm leading-relaxed text-slate-300">
            Super-Admin promo codes apply to monthly subscriptions only, can be redeemed once per host, and cannot be combined with another host discount. Billing is in CAD; ask support about taxes or invoices.
          </p>
        </div>
      </section>
      <section className="mt-10 overflow-x-auto rounded-2xl border border-white/10">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-[#111821] text-white">
            <tr>
              <th className="px-4 py-3">Feature</th>
              {activePlans.map((plan) => (
                <th key={plan.id} className="px-4 py-3">{plan.name}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {hostingFeatures.map((feature) => (
              <tr key={feature.id}>
                <th className="px-4 py-3 font-medium text-slate-300">
                  <span className="block text-white">{feature.title}</span>
                  <span className="mt-1 block text-xs text-slate-400">{feature.description}</span>
                </th>
                {activePlans.map((plan) => (
                  <td key={plan.id} className="px-4 py-3">
                    {feature.planIds.includes(plan.id)
                      ? <Check className="h-4 w-4 text-emerald-300" aria-label="Included" />
                      : <span className="text-slate-600">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
};
