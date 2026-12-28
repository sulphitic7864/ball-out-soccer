import React, { useMemo, useState } from 'react';
import { Calendar, MapPin, Trophy } from 'lucide-react';
import type { HostSport, LeagueDatabase } from '../types.ts';

interface PublicSchedulesPageProps {
  db: LeagueDatabase;
  onOpenLeague: (leagueId: string) => void;
}

export const PublicSchedulesPage: React.FC<PublicSchedulesPageProps> = ({ db, onOpenLeague }) => {
  const [sportFilter, setSportFilter] = useState<'All Sports' | HostSport>('All Sports');
  const publicLeagueIds = useMemo(
    () =>
      new Set(
        db.leagues
          .filter((league) => league.visibility !== 'private' && league.status !== 'DRAFT' && !league.unpublishedAt)
          .map((league) => league.id)
      ),
    [db.leagues]
  );
  const upcomingMatches = useMemo(
    () =>
      db.matches
        .filter(
          (match) =>
            publicLeagueIds.has(match.leagueId) &&
            match.status === 'Scheduled' &&
            match.scheduleAlertStatus !== 'Cancelled'
        )
        .filter((match) => {
          if (sportFilter === 'All Sports') return true;
          const league = db.leagues.find((entry) => entry.id === match.leagueId);
          return (league?.sport || 'soccer') === sportFilter;
        })
        .sort((a, b) =>
          `${a.scheduledDate} ${a.scheduledTime}`.localeCompare(`${b.scheduledDate} ${b.scheduledTime}`)
        ),
    [db.leagues, db.matches, publicLeagueIds, sportFilter]
  );

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-5 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Players</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold text-white sm:text-4xl">
            Public schedules
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Browse upcoming games from public leagues, tournaments, and pickup events.
          </p>
        </div>
        <label className="text-xs font-semibold text-slate-300">
          Sport
          <select
            value={sportFilter}
            onChange={(event) => setSportFilter(event.target.value as typeof sportFilter)}
            className="mt-1.5 block min-h-10 min-w-48 rounded-lg border border-white/15 bg-[#111821] px-3 text-sm text-white"
          >
            <option>All Sports</option>
            <option value="soccer">Soccer</option>
            <option value="basketball">Basketball</option>
            <option value="volleyball">Volleyball</option>
          </select>
        </label>
      </header>
      <section className="mt-6 space-y-3">
        {upcomingMatches.map((match) => {
          const league = db.leagues.find((entry) => entry.id === match.leagueId);
          if (!league) return null;
          return (
            <article
              key={match.id}
              className="flex flex-col gap-4 rounded-xl border border-white/10 bg-[#111821] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <Trophy className="h-4 w-4 text-emerald-300" />
                  <span>{league.name}</span>
                  <span>·</span>
                  <span className="capitalize">{league.sport || 'soccer'}</span>
                  <span>·</span>
                  <span>{match.stage}</span>
                </div>
                <h2 className="mt-2 font-display text-lg font-bold text-white">
                  {match.homeTeamName} <span className="text-slate-500">vs</span> {match.awayTeamName}
                </h2>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    {match.scheduledDate} · {match.scheduledTime}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    {league.locationName}{match.fieldNumber ? ` · ${match.fieldNumber}` : ''}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenLeague(league.id)}
                className="min-h-10 shrink-0 rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/5"
              >
                Open event
              </button>
              {league.externalRegistrationUrl && (
                <a
                  href={league.externalRegistrationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Register on league website
                </a>
              )}
            </article>
          );
        })}
        {upcomingMatches.length === 0 && (
          <p className="rounded-xl border border-white/10 bg-[#111821] p-8 text-center text-sm text-slate-400">
            No upcoming public matches are scheduled for this sport yet.
          </p>
        )}
      </section>
    </main>
  );
};
