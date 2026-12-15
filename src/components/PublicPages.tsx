import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Check, Search, ShieldCheck, Trophy } from 'lucide-react';
import type { HostingPlan } from '../types.ts';

type PublicPage = 'what-are-we' | 'plans' | 'help';
type BillingCycle = 'monthly' | 'season' | 'event';

interface PublicPagesProps {
  page: PublicPage;
  plans: HostingPlan[];
  onBrowseLeagues: () => void;
  onHostSignUp: () => void;
}

const guides = [
  {
    title: 'Create your organizer account',
    category: 'Hosts',
    body: 'Open Admin Hosting, create an account with your email and password, and choose a hosting plan. Your competitions remain separate from other organizers.',
  },
  {
    title: 'Create a public or private competition',
    category: 'Hosts',
    body: 'Public competitions appear in Leagues & Events. Private competitions stay hidden from discovery and require an invite code to view and register.',
  },
  {
    title: 'Connect Stripe for player payments',
    category: 'Payments',
    body: 'Configure your Stripe account and payment settings before opening registrations. Use test mode first, verify checkout and webhook delivery, then switch to live mode.',
  },
  {
    title: 'Register a team or player',
    category: 'Players',
    body: 'Browse Leagues & Events, choose a competition, complete its roster and waiver details, then finish the displayed payment steps.',
  },
  {
    title: 'Switch between your leagues',
    category: 'Players',
    body: 'When your account is registered in multiple competitions, choose the active league from the top-bar switcher. Schedule, standings, market, and community views follow that competition.',
  },
  {
    title: 'View schedules and standings',
    category: 'Players',
    body: 'Open the Schedule & Standings view to review your fixtures and competition table. Match updates and player stats are tracked within each league.',
  },
];

export const PublicPages: React.FC<PublicPagesProps> = ({
  page,
  plans,
  onBrowseLeagues,
  onHostSignUp,
}) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [query, setQuery] = useState('');
  const filteredGuides = useMemo(() => {
    const search = query.trim().toLowerCase();
    return guides.filter(
      (guide) =>
        !search ||
        `${guide.title} ${guide.category} ${guide.body}`.toLowerCase().includes(search)
    );
  }, [query]);

  if (page === 'what-are-we') {
    return (
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 lg:py-20">
        <section className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-6">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Ball Out Soccer</p>
            <h1 className="font-display text-4xl font-extrabold leading-tight text-white sm:text-6xl">
              Your league. Your home field. Your community.
            </h1>
            <p className="max-w-2xl text-lg leading-relaxed text-slate-300">
              Ball Out Soccer gives organizers running leagues, weekend tournaments, and pickup games
              an instant digital home for registrations, rosters, schedules, standings, and player
              updates—without losing control of how their competition runs.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onBrowseLeagues}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                Explore leagues & events <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onHostSignUp}
                className="min-h-11 rounded-lg border border-white/15 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/5"
              >
                Host a competition
              </button>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <article className="rounded-2xl border border-white/10 bg-[#111821] p-5">
              <Trophy className="mb-4 h-6 w-6 text-amber-300" />
              <h2 className="font-display text-xl font-bold text-white">Run your way</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Set up teams, players, fixtures, capacity, and season details in one organizer workspace.
              </p>
            </article>
            <article className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:mt-10">
              <ShieldCheck className="mb-4 h-6 w-6 text-emerald-300" />
              <h2 className="font-display text-xl font-bold text-white">Public or private</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                List publicly for open discovery, or keep a closed group private behind an invite code.
              </p>
            </article>
          </div>
        </section>
        <section className="mt-16 grid gap-4 border-t border-white/10 pt-10 md:grid-cols-3">
          {[
            ['Leagues', 'Manage a season with dedicated rosters, fixtures, results, and standings.'],
            ['Weekend tournaments', 'Publish event details, accept team registrations, and share match updates.'],
            ['Pickup runs', 'Set player and position caps, then organize sign-ups and game-day details.'],
          ].map(([title, body]) => (
            <article key={title} className="rounded-xl border border-white/10 bg-[#111821] p-5">
              <h3 className="font-display text-lg font-bold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{body}</p>
            </article>
          ))}
        </section>
      </main>
    );
  }

  if (page === 'plans') {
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
          {plans.filter((plan) => plan.active).map((plan) => {
            const price = plan[priceField];
            return (
              <article key={plan.id} className="flex flex-col rounded-2xl border border-white/10 bg-[#111821] p-6">
                <h2 className="font-display text-2xl font-bold text-white">{plan.name}</h2>
                <p className="mt-2 min-h-10 text-sm text-slate-400">{plan.description}</p>
                <p className="mt-5 text-3xl font-extrabold text-white">
                  {price === null ? 'Contact us' : `$${price.toFixed(2)}`}
                  {price !== null && <span className="ml-1 text-sm font-medium text-slate-400">CAD / {billingCycle === 'monthly' ? 'month' : billingCycle}</span>}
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
                {plans.filter((plan) => plan.active).map((plan) => (
                  <th key={plan.id} className="px-4 py-3">{plan.name}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {Array.from(new Set(plans.filter((plan) => plan.active).flatMap((plan) => plan.features))).map((feature) => (
                <tr key={feature}>
                  <th className="px-4 py-3 font-medium text-slate-300">{feature}</th>
                  {plans.filter((plan) => plan.active).map((plan) => (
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
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6">
      <header className="max-w-2xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Help center</p>
        <h1 className="mt-3 font-display text-4xl font-extrabold text-white">Tips &amp; Help</h1>
        <p className="mt-3 text-slate-300">Search guides for organizers and players.</p>
      </header>
      <label className="mt-7 flex items-center gap-3 rounded-xl border border-white/10 bg-[#111821] px-4">
        <Search className="h-5 w-5 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search setup, Stripe, registrations, leagues…"
          aria-label="Search help guides"
          className="min-h-12 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
        />
      </label>
      <section className="mt-6 grid gap-3 sm:grid-cols-2">
        {filteredGuides.map((guide) => (
          <article key={guide.title} className="rounded-xl border border-white/10 bg-[#111821] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <BookOpen className="h-4 w-4" /> {guide.category}
            </div>
            <h2 className="mt-3 font-display text-lg font-bold text-white">{guide.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">{guide.body}</p>
          </article>
        ))}
        {filteredGuides.length === 0 && (
          <p className="rounded-xl border border-white/10 bg-[#111821] p-5 text-sm text-slate-400">
            No guides match that search. Try “Stripe”, “private”, or “schedule”.
          </p>
        )}
      </section>
    </main>
  );
};
