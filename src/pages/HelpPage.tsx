import React, { useMemo, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import type { LeagueDatabase } from '../types.ts';
import { SupportDeskPanel } from '../components/SupportDeskPanel.tsx';

interface HelpPageProps {
  db: LeagueDatabase;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
}

const guides = [
  {
    title: 'Create your organizer account',
    category: 'Hosts',
    body: 'Create an organizer account and choose a hosting plan. If you already have a player account, open Admin Hosting and enable hosting for that account first. Your competitions remain separate from other organizers; host access does not grant platform-owner permissions.',
  },
  {
    title: 'Create a public or private competition',
    category: 'Hosts',
    body: 'Public competitions appear in Leagues & Events. Private competitions stay hidden from discovery and require an invite code to view and register.',
  },
  {
    title: 'Connect Stripe for player payments',
    category: 'Payments',
    body: 'Configure your Stripe API and webhook settings on the server before opening registrations. Keep secret keys out of source control, test checkout and webhook delivery in test mode, then switch to live mode.',
  },
  {
    title: 'Protect organizer and platform access',
    category: 'Security',
    body: 'Sign in with the account assigned to your role. Organizer access is limited to competitions you manage; platform-wide controls are reserved for the site owner. Never share passwords or verification codes.',
  },
  {
    title: 'Use a private event invite code',
    category: 'Invites',
    body: 'Private competitions are not included in public discovery. Enter the six-character event invite code in Players to unlock that competition. Keep host setup codes separate from event invite codes.',
  },
  {
    title: 'Choose rules for your sport',
    category: 'Rules',
    body: 'Hosts select the sport and competition format when creating an event. Review the event-specific rules before registering; soccer, basketball, and volleyball competitions can each have different roster and match requirements.',
  },
  {
    title: 'Send a player support ticket',
    category: 'Support',
    body: 'Open Tips & Help while signed in, choose the league or event, select a category, and describe the issue. The ticket is delivered to that competition’s host inbox.',
  },
  {
    title: 'Escalate a host support request',
    category: 'Hosts',
    body: 'Review player tickets in Admin Hosting. If an issue needs platform assistance, use Escalate to platform; the site owner can reply from the platform escalation inbox.',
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

export const HelpPage: React.FC<HelpPageProps> = ({ db, onDatabaseUpdate }) => {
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
      <div className="mt-10">
        <SupportDeskPanel mode="player" db={db} onDatabaseUpdate={onDatabaseUpdate} />
      </div>
    </main>
  );
};
