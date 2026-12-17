import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { HostingPlan } from '../types.ts';

type BillingCycle = 'monthly' | 'season' | 'event';

interface PlansPageProps {
  plans: HostingPlan[];
  onHostSignUp: () => void;
}

export const PlansPage: React.FC<PlansPageProps> = ({ plans, onHostSignUp }) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const priceField = ({
    monthly: 'monthlyPriceCad',
    season: 'perSeasonPriceCad',
    event: 'perEventPriceCad',
  } as const)[billingCycle];
  const activePlans = plans.filter((plan) => plan.active);

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6">
      <header className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Organizer plans</p>
        <h1 className="mt-3 font-display text-4xl font-extrabold text-white sm:text-5xl">
          Choose a plan that fits your season
        </h1>
        <p className="mt-4 text-slate-300">
          Compare organizer tools across three tiers. Prices are shown in CAD and will appear once
          configured by the platform owner.
        </p>
        <div className="mt-7 inline-flex rounded-xl border border-white/10 bg-[#111821] p-1">
          {([
            ['monthly', 'Monthly'],
            ['season', 'Per Season'],
            ['event', 'Per Event'],
          ] as const).map(([cycle, label]) => (
            <button
              key={cycle}
              type="button"
              aria-pressed={billingCycle === cycle}
              onClick={() => setBillingCycle(cycle)}
              className={`min-h-10 rounded-lg px-4 text-sm font-semibold ${
                billingCycle === cycle ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      <section className="mt-10 grid gap-5 lg:grid-cols-3">
        {activePlans.map((plan) => {
          const price = plan[priceField];
          return (
            <article key={plan.id} className="flex flex-col rounded-2xl border border-white/10 bg-[#111821] p-6">
              <h2 className="font-display text-2xl font-bold text-white">{plan.name}</h2>
              <p className="mt-2 min-h-10 text-sm text-slate-400">{plan.description}</p>
              <p className="mt-5 text-3xl font-extrabold text-white">
                {price === null ? 'Contact us' : `$${price.toFixed(2)}`}
                {price !== null && (
                  <span className="ml-1 text-sm font-medium text-slate-400">
                    CAD / {billingCycle === 'monthly' ? 'month' : billingCycle}
                  </span>
                )}
              </p>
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
                onClick={onHostSignUp}
                className="mt-7 min-h-11 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                Get started
              </button>
            </article>
          );
        })}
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
            {Array.from(new Set(activePlans.flatMap((plan) => plan.features))).map((feature) => (
              <tr key={feature}>
                <th className="px-4 py-3 font-medium text-slate-300">{feature}</th>
                {activePlans.map((plan) => (
                  <td key={plan.id} className="px-4 py-3">
                    {plan.features.includes(feature)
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
