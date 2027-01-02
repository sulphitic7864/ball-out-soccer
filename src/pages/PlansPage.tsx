import React, { useEffect, useState } from 'react';
import { Check, PackageCheck, Sparkles, Trophy } from 'lucide-react';
import type {
  HostingAddon,
  HostingFeature,
  HostingPlan,
  LinkLeagueOffering,
  PlatformFeeAddonOffer,
} from '../types.ts';
import {
  DEFAULT_HOSTING_ADDONS,
  DEFAULT_HOSTING_FEATURES,
  DEFAULT_HOSTING_PLANS,
  HOSTING_PLAN_TIER_DETAILS,
} from '../utils/hostingPlanTiers.ts';

type BillingCycle = 'monthly' | 'season' | 'promo';

function promoOfferPrice(plan: HostingPlan): number | null {
  if (plan.promoPriceCad !== null && plan.promoPriceCad !== undefined) {
    return plan.promoPriceCad;
  }
  const defaultPlan = DEFAULT_HOSTING_PLANS.find((entry) => entry.id === plan.id);
  const fourMonthPrice = plan.perSeasonPriceCad === undefined
    ? defaultPlan?.perSeasonPriceCad ?? null
    : plan.perSeasonPriceCad;
  return fourMonthPrice === null
    ? null
    : fourMonthPrice * (plan.promoPurchaseTermMonths || 4) / 4;
}

function formatPromoCountdown(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}d ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface PlansPageProps {
  plans: HostingPlan[];
  hostingFeatures?: HostingFeature[];
  hostingAddons?: HostingAddon[];
  linkLeagueOffering?: LinkLeagueOffering;
  platformFeeAddonOffer?: PlatformFeeAddonOffer;
  supportEmail?: string;
  onHostSignUp: () => void;
}

export const PlansPage: React.FC<PlansPageProps> = ({
  plans,
  hostingFeatures = DEFAULT_HOSTING_FEATURES,
  hostingAddons = DEFAULT_HOSTING_ADDONS,
  linkLeagueOffering,
  platformFeeAddonOffer,
  supportEmail = 'lifeis2fresh@gmail.com',
  onHostSignUp,
}) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [seasonTermMonths, setSeasonTermMonths] = useState<4 | 8 | 12>(4);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!plans.some((plan) => plan.promoEndsAt)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [plans]);
  const activePlans = plans.filter((plan) => plan.active);
  const standalonePerks = hostingFeatures.filter((feature) =>
    feature.id !== 'link-your-league' &&
    Number.isFinite(feature.standalonePriceCad) &&
    Number(feature.standalonePriceCad) > 0
  );
  const promoPlans = activePlans.filter(
    (plan) => (promoOfferPrice(plan) || 0) > 0 && plan.promoTargetPlanId &&
      activePlans.some((target) => target.id === plan.promoTargetPlanId && target.id !== plan.id) &&
      (!plan.promoEndsAt || Date.parse(plan.promoEndsAt) > now)
  );
  const visiblePlans = billingCycle === 'promo' ? promoPlans : activePlans;

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Organizer plans</p>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-white sm:text-5xl">
          Choose a plan that fits your season
        </h1>
        <p className="mt-4 text-slate-300">
          Compare organizer tools across plans. Prices are in CAD. Promos charge for the configured purchase term and include the selected unlock plan for its configured access term, starting immediately or after your current hosting term.
        </p>
        <div className="mt-7 grid w-full max-w-xl grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#111821] p-1 sm:inline-grid sm:w-auto">
          {([
            ['monthly', 'Monthly'],
            ['season', 'Season'],
            ['promo', 'Promos'],
          ] as const).map(([cycle, label]) => (
            <button
              key={cycle}
              type="button"
              aria-pressed={billingCycle === cycle}
              onClick={() => setBillingCycle(cycle)}
              className={`min-h-10 whitespace-nowrap rounded-lg px-2 text-xs font-semibold sm:px-4 sm:text-sm ${
                billingCycle === cycle ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {billingCycle === 'season' && (
          <label className="mx-auto mt-3 flex max-w-xs items-center justify-center gap-3 text-left text-sm text-slate-300">
            Season length
            <select
              value={seasonTermMonths}
              onChange={(event) => setSeasonTermMonths(Number(event.target.value) as 4 | 8 | 12)}
              className="min-h-10 rounded-lg border border-white/10 bg-[#111821] px-3 text-sm text-white"
            >
              <option value={4}>4 months</option>
              <option value={8}>8 months</option>
              <option value={12}>1 year</option>
            </select>
          </label>
        )}
      </header>
      {billingCycle === 'promo' && promoPlans.length === 0 && (
        <section className="mx-auto mt-8 max-w-3xl rounded-2xl border border-violet-300/20 bg-violet-300/5 p-6 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-200">Promotional bundles</p>
          <h2 className="mt-2 font-display text-2xl font-bold text-white">No active promos right now</h2>
          <p className="mt-2 text-sm text-slate-300">
            Check back soon for limited-time plan bundles. Active promotions will show their price,
            included plan, access term, and offer countdown here.
          </p>
        </section>
      )}
      <section className="mt-10 grid gap-5 lg:grid-cols-3">
        {visiblePlans.map((plan) => {
          const defaultPlan = DEFAULT_HOSTING_PLANS.find((entry) => entry.id === plan.id);
          const price = billingCycle === 'monthly'
            ? plan.monthlyPriceCad === undefined
              ? defaultPlan?.monthlyPriceCad ?? null
              : plan.monthlyPriceCad
            : billingCycle === 'season'
              ? plan.perSeasonPriceCad === undefined
                ? defaultPlan?.perSeasonPriceCad ?? null
                : plan.perSeasonPriceCad
              : promoOfferPrice(plan);
          const displayPrice = billingCycle === 'season' && price !== null
            ? price * seasonTermMonths / 4
            : price;
          const promoTargetPlan = billingCycle === 'promo'
            ? activePlans.find((candidate) => candidate.id === plan.promoTargetPlanId)
            : undefined;
          const entitlementPlan = promoTargetPlan || plan;
          const displayName = billingCycle === 'promo'
            ? `Unlock ${entitlementPlan.name}`
            : plan.name;
          const includedFeatures = hostingFeatures.filter((feature) =>
            feature.planIds.includes(entitlementPlan.id)
          );
          const editableDetails = {
            maxEvents: entitlementPlan.maxEvents ?? HOSTING_PLAN_TIER_DETAILS[entitlementPlan.id].maxEvents,
            maxTeams: entitlementPlan.maxTeams ?? HOSTING_PLAN_TIER_DETAILS[entitlementPlan.id].maxTeams,
            maxPlayers: entitlementPlan.maxPlayers ?? HOSTING_PLAN_TIER_DETAILS[entitlementPlan.id].maxPlayers,
            platformFee: entitlementPlan.platformFee || HOSTING_PLAN_TIER_DETAILS[entitlementPlan.id].platformFee,
            uiLayouts: entitlementPlan.uiLayouts ?? HOSTING_PLAN_TIER_DETAILS[entitlementPlan.id].uiLayouts,
            annualPerk: entitlementPlan.annualPerk || HOSTING_PLAN_TIER_DETAILS[entitlementPlan.id].annualPerk,
          };
          return (
            <article key={plan.id} className="flex flex-col rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
              <h2 className="font-display text-2xl font-bold text-white">{displayName}</h2>
              <p className="mt-2 min-h-10 text-sm text-slate-400">
              {billingCycle === 'promo'
                ? `Pay the ${plan.promoPurchaseTermMonths || 4}-month ${plan.name} price and get ${entitlementPlan.name} at no extra cost for ${plan.promoTermMonths || 4} months, starting immediately or after your current plan ends.`
                : plan.description}
              </p>
              {billingCycle !== 'promo' &&
                plan.id !== 'club' &&
                linkLeagueOffering?.active && (
                  <p className="mt-2 text-xs font-semibold text-emerald-200">
                    Link Your League schedule pages are available as a ${linkLeagueOffering.priceCad.toFixed(2)} CAD / league / month add-on.
                  </p>
                )}
              <p className="mt-5 text-3xl font-extrabold text-white">
                {displayPrice === null ? 'Contact us' : `$${displayPrice.toFixed(2)}`}
                {displayPrice !== null && (
                  <span className="ml-1 text-sm font-medium text-slate-400">
                    CAD / {billingCycle === 'monthly'
                      ? 'month'
                      : billingCycle === 'season'
                        ? seasonTermMonths === 12 ? 'year' : `${seasonTermMonths} months`
                        : 'one-time'}
                  </span>
                )}
              </p>
              {billingCycle === 'promo' && promoTargetPlan && (
                <p className="mt-2 rounded-lg border border-violet-300/20 bg-violet-300/5 p-3 text-xs text-violet-100">
                  Unlocks <strong>{entitlementPlan.name}</strong> for {plan.promoTermMonths || 4} months, starting immediately or after your current plan ends.
                  {plan.promoEndsAt && (
                    <span className="mt-1 block font-semibold">
                      Offer ends in {formatPromoCountdown(Date.parse(plan.promoEndsAt) - now)}
                    </span>
                  )}
                </p>
              )}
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
                {includedFeatures.map((feature) => (
                  <li key={feature.id} className="flex gap-2 text-sm text-slate-300">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                    <span>
                      <strong className="font-semibold text-white">{feature.title}</strong>
                      <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">{feature.description}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={async () => {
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
      {standalonePerks.length > 0 && (
        <section className="mt-8" aria-labelledby="standalone-perks-title">
          <h2 id="standalone-perks-title" className="font-display text-2xl font-bold text-white">
            Standalone league perks
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Subscribe to individual tools for one league without buying a hosting plan, or choose a plan that includes them.
            Standalone perks renew monthly per league.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {standalonePerks.map((feature) => (
              <article key={feature.id} className="flex flex-col rounded-xl border border-violet-300/20 bg-[#111821] p-5">
                <h3 className="font-display text-xl font-bold text-white">{feature.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-300">{feature.description}</p>
                <p className="mt-4 text-xl font-extrabold text-white">
                  ${Number(feature.standalonePriceCad).toFixed(2)} CAD
                  <span className="ml-1 text-xs font-medium text-slate-400">/ league / month</span>
                </p>
                <button
                  type="button"
                  onClick={onHostSignUp}
                  className="mt-4 min-h-11 rounded-lg bg-violet-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-violet-300"
                >
                  Choose a league
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
      {((linkLeagueOffering?.active && linkLeagueOffering.public) ||
        (platformFeeAddonOffer?.active && platformFeeAddonOffer.monthlyPriceCad > 0)) && (
        <section className="mt-8" aria-labelledby="public-addons-title">
          <h2 id="public-addons-title" className="font-display text-2xl font-bold text-white">
            Optional organizer add-ons
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {platformFeeAddonOffer?.active && platformFeeAddonOffer.monthlyPriceCad > 0 && (
              <article className="flex flex-col rounded-2xl border border-amber-300/20 bg-[#111821] p-5 sm:p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-amber-200">
                  Organizer add-on
                </p>
                <h3 className="mt-2 font-display text-xl font-bold text-white">
                  {platformFeeAddonOffer.title}
                </h3>
                <p className="mt-2 flex-1 text-sm text-slate-300">
                  {platformFeeAddonOffer.description}
                </p>
                <p className="mt-4 text-xl font-extrabold text-white">
                  ${platformFeeAddonOffer.monthlyPriceCad.toFixed(2)} CAD
                  <span className="ml-1 text-xs font-medium text-slate-400">/ month</span>
                </p>
                <button
                  type="button"
                  onClick={onHostSignUp}
                  className="mt-4 min-h-11 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Get started
                </button>
              </article>
            )}
            {linkLeagueOffering?.active && linkLeagueOffering.public && (
              <article className="flex flex-col rounded-2xl border border-emerald-300/20 bg-[#111821] p-5 sm:p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-300">
                  League website listing
                </p>
                <h3 className="mt-2 font-display text-xl font-bold text-white">
                  {linkLeagueOffering.title}
                </h3>
                <p className="mt-2 flex-1 text-sm text-slate-300">
                  {linkLeagueOffering.description} Create a schedule-only page without a hosting plan, or add it to another plan. Enterprise includes it.
                </p>
                <p className="mt-4 text-xl font-extrabold text-white">
                  ${linkLeagueOffering.priceCad.toFixed(2)} CAD
                  <span className="ml-1 text-xs font-medium text-slate-400">/ league / month</span>
                </p>
                <button
                  type="button"
                  onClick={onHostSignUp}
                  className="mt-4 min-h-11 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Link your league
                </button>
              </article>
            )}
          </div>
        </section>
      )}
      <section className="mt-8" aria-labelledby="plans-faq-title">
        <h2 id="plans-faq-title" className="font-display text-2xl font-bold text-white">
          Plans &amp; Pricing FAQ
        </h2>
        <div className="mt-4 grid gap-2 md:grid-cols-2">
          {[
            ['Which billing cycles are available?', 'Choose a monthly subscription, a 4-, 8-, or 12-month season, or a Super Admin configured promo that unlocks another plan for its selected access term. Promo access starts immediately if you do not have an active hosting plan; otherwise it starts after the current plan ends. If you buy a promo while on a monthly plan, the monthly plan is scheduled to end at the next renewal after successful payment. Promo terms can be configured from 1 to 24 months. Season prices scale from the configured 4-month season price. Prices are shown in CAD.'],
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
            href={`mailto:${supportEmail}?subject=Ball%20Out%20Soccer%20add-on%20pricing`}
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
    </main>
  );
};
