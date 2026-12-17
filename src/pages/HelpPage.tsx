import React, { useMemo, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';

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

export const HelpPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const filteredGuides = useMemo(() => {
    const search = query.trim().toLowerCase();
    return guides.filter(
      (guide) =>
        !search ||
        `${guide.title} ${guide.category} ${guide.body}`.toLowerCase().includes(search)
    );
  }, [query]);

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
