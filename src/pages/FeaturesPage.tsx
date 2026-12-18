import React from 'react';
import { CalendarDays, Car, LockKeyhole, MessageSquare, ShieldCheck, Trophy, Users } from 'lucide-react';

const features = [
  {
    icon: Trophy,
    title: 'Soccer, Basketball & Volleyball',
    description: 'Create leagues, tournaments, and pickup runs for three sports, with event-specific registration and rules.',
  },
  {
    icon: LockKeyhole,
    title: 'Public or invite-only',
    description: 'Publish an event for discovery or keep it private and grant access with its invite code.',
  },
  {
    icon: Users,
    title: 'Dedicated event spaces',
    description: 'Keep rosters, fixtures, standings, transfer activity, clubhouse, and league community scoped to the competition.',
  },
  {
    icon: CalendarDays,
    title: 'Schedules & standings',
    description: 'Publish fixtures and results, track tables and player stats, and keep match information easy to find.',
  },
  {
    icon: MessageSquare,
    title: 'Community & messaging',
    description: 'Use league communities for team updates and polls, plus the platform community for conversations across events.',
  },
  {
    icon: Car,
    title: 'Matchday coordination',
    description: 'Coordinate rides, open roster spots, and substitute requests for upcoming matches.',
  },
  {
    icon: ShieldCheck,
    title: 'Purpose-built workspaces',
    description: 'Separate tools for the platform owner, league hosts, and players, each with role-appropriate access.',
  },
];

export const FeaturesPage: React.FC = () => (
  <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 lg:py-16">
    <header className="mx-auto max-w-3xl text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Platform features</p>
      <h1 className="mt-3 font-display text-4xl font-extrabold text-white sm:text-5xl">
        Run the event. Build the community.
      </h1>
      <p className="mt-4 text-slate-300">
        Tools for organizers and players, from registration through the final whistle.
      </p>
    </header>
    <section className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {features.map(({ icon: Icon, title, description }) => (
        <article key={title} className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <Icon className="h-6 w-6 text-emerald-300" />
          <h2 className="mt-4 font-display text-xl font-bold text-white">{title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">{description}</p>
        </article>
      ))}
    </section>
  </main>
);
