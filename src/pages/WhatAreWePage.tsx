import React from 'react';
import { ArrowRight, ShieldCheck, Trophy } from 'lucide-react';

interface WhatAreWePageProps {
  onBrowseLeagues: () => void;
  onHostSignUp: () => void;
}

export const WhatAreWePage: React.FC<WhatAreWePageProps> = ({
  onBrowseLeagues,
  onHostSignUp,
}) => (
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
