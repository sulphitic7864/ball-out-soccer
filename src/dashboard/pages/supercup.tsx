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
} from '../../types.ts';

import type { AdminDashboardPageScope } from '../useAdminDashboardState.tsx';

export function SupercupPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { GitBranch, Lock, Save, StandardModal, Trophy, awayScore, checkCoEdTeamCompliance, computeChampionsCupSeeds, cupBonusPrize, cupName, cupScores, cupSeasonLabel, db, homeScore, onDatabaseUpdate, setCupBonusPrize, setCupName, setCupScores, setCupSeasonLabel, setStatusMsg, useState } = scope;
  const [controlsModalOpen, setControlsModalOpen] = useState(false);
  const [editingScoreMatchId, setEditingScoreMatchId] = useState('');
  const [confirmScoreMatchId, setConfirmScoreMatchId] = useState('');
  const seeds = computeChampionsCupSeeds(
    db.championsCup.linkedLeagueIds,
    db.leagues,
    db.teams,
    db.matches
  );
  const finalMatchCount = db.championsCup.matches.filter((match) => match.status === 'Final').length;
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-amber-400/20 bg-gradient-to-br from-[#1b2028] via-[#111821] to-[#0c1118] p-5 sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-20 h-56 w-56 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="relative space-y-6">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-300/25 bg-amber-300/10">
                <Trophy className="h-6 w-6 text-amber-300" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">Co-Ed Championship</p>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${db.championsCup.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-slate-400'}`}>
                    {db.championsCup.enabled ? 'Live on homepage' : 'Hidden'}
                  </span>
                </div>
                <h1 className="mt-2 font-display text-2xl font-bold text-white sm:text-3xl">
                  {cupName || 'Champion of Champions Super Cup'}
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  {cupSeasonLabel || 'Season competition'} · Division leaders qualify for an automatically advancing knockout bracket.
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setControlsModalOpen(true)} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-300 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2">
              <Lock className="h-4 w-4" />
              Edit Cup Controls
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: 'Linked divisions', value: db.championsCup.linkedLeagueIds.length },
              { label: 'Qualified seeds', value: seeds.length },
              { label: 'Cup fixtures', value: db.championsCup.matches.length },
              { label: 'Finals recorded', value: `${finalMatchCount}/${db.championsCup.matches.length}` },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{stat.label}</p>
                <p className="mt-1 font-mono-num text-xl font-bold text-white">{stat.value}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <StandardModal
              open={controlsModalOpen}
              title="Champion of Champions Super Cup Controls"
              description="Configure visibility, competition rules, and linked leagues."
              size="wide"
              onClose={() => setControlsModalOpen(false)}
              footer={<div className="flex justify-end"><button type="button" onClick={() => setControlsModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Close</button></div>}
            >
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-amber-400" />
                  <h2 className="font-display text-2xl font-bold text-white">
                    Champion of Champions Super Cup Controls
                  </h2>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-emerald-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={db.championsCup.enabled}
                    onChange={async (e) => {
                      const r = await fetch('/api/super-cup', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ enabled: e.target.checked }),
                      });
                      if (r.ok) {
                        onDatabaseUpdate(await r.json());
                        setStatusMsg(`Super Cup tracker ${e.target.checked ? 'enabled' : 'hidden'} on homepage.`);
                      }
                    }}
                  />
                  <span>Show on Homepage</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Cup Title</label>
                  <input
                    type="text"
                    value={cupName}
                    onChange={(e) => setCupName(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Season Label</label>
                  <input
                    type="text"
                    value={cupSeasonLabel}
                    onChange={(e) => setCupSeasonLabel(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Bonus Cash Prize & Free Entry Reward
                  </label>
                  <input
                    type="text"
                    value={cupBonusPrize}
                    onChange={(e) => setCupBonusPrize(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-amber-300 font-semibold"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  const r = await fetch('/api/super-cup', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      name: cupName,
                      seasonLabel: cupSeasonLabel,
                      bonusPrizeText: cupBonusPrize,
                    }),
                  });
                  if (r.ok) {
                    onDatabaseUpdate(await r.json());
                    setStatusMsg('Super Cup title & bonus cash prize saved.');
                  }
                }}
                className="min-h-[40px] rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Save Cup Title & Prize
              </button>

              {/* Co-Ed Gender Ratio & Anti-Ringer Rules */}
              <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-3 text-xs">
                <div className="font-semibold text-white">Co-Ed Fair-Play & Anti-Ringer Rules</div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={db.championsCup.enforceGenderRatio}
                      onChange={async (e) => {
                        const r = await fetch('/api/super-cup', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ enforceGenderRatio: e.target.checked }),
                        });
                        if (r.ok) onDatabaseUpdate(await r.json());
                      }}
                    />
                    <span>Enforce On-Field Co-Ed Gender Ratio</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Min Female on Pitch:</span>
                    <select
                      value={db.championsCup.minFemaleOnField}
                      onChange={async (e) => {
                        const r = await fetch('/api/super-cup', {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ minFemaleOnField: Number(e.target.value) }),
                        });
                        if (r.ok) onDatabaseUpdate(await r.json());
                      }}
                      className="rounded border border-white/15 bg-[#111821] px-2.5 py-1 text-white font-mono-num"
                    >
                      <option value={1}>1 Female</option>
                      <option value={2}>2 Females</option>
                      <option value={3}>3 Females</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={db.championsCup.lockRostersToRegularSeason}
                    onChange={async (e) => {
                      const r = await fetch('/api/super-cup', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ lockRostersToRegularSeason: e.target.checked }),
                      });
                      if (r.ok) onDatabaseUpdate(await r.json());
                    }}
                  />
                  <span>
                    Lock Cup Rosters to Regular-Season Squads (Min {db.championsCup.minRegularSeasonGames} GP · Blocks Outside Ringers)
                  </span>
                </label>
              </div>

              {/* Link Any Leagues */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Linked Leagues ({db.championsCup.linkedLeagueIds.length} Selected — Auto-Scales Bracket)
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await fetch('/api/super-cup/generate-bracket', { method: 'POST' });
                      if (r.ok) {
                        onDatabaseUpdate(await r.json());
                        setStatusMsg('Auto-scaled knockout bracket refreshed from latest division leaders.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 cursor-pointer"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    <span>Refresh Bracket</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {db.leagues.filter((league) => league.division === 'Co-Ed').map((lg) => {
                    const linked = db.championsCup.linkedLeagueIds.includes(lg.id);
                    return (
                      <label
                        key={lg.id}
                        className={`flex items-center justify-between rounded-xl border p-3 text-xs cursor-pointer ${
                          linked
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-white'
                            : 'border-white/10 bg-[#090D12] text-slate-300'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={linked}
                            onChange={async (e) => {
                              const nextIds = e.target.checked
                                ? [...db.championsCup.linkedLeagueIds, lg.id]
                                : db.championsCup.linkedLeagueIds.filter((id) => id !== lg.id);
                              const r = await fetch('/api/super-cup', {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ linkedLeagueIds: nextIds }),
                              });
                              if (r.ok) {
                                onDatabaseUpdate(await r.json());
                                setStatusMsg(
                                  `Super Cup updated to ${nextIds.length} division${nextIds.length === 1 ? '' : 's'} — bracket auto-scaled.`
                                );
                              }
                            }}
                          />
                          <span>{lg.name}</span>
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {lg.dayOfWeek.slice(0, 3)} · {lg.division}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            </StandardModal>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">Qualified Division Seeds</h2>
                <p className="mt-1 text-xs text-slate-400">Current leaders, ranked by season performance.</p>
              </div>
              <span className="rounded-lg border border-amber-300/20 bg-amber-300/10 px-2.5 py-1 font-mono-num text-xs font-bold text-amber-200">
                {seeds.length} {seeds.length === 1 ? 'seed' : 'seeds'}
              </span>
            </div>
            {seeds.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-[#090D12] px-4 py-8 text-center">
                <Trophy className="mx-auto h-7 w-7 text-slate-500" />
                <p className="mt-3 text-sm font-semibold text-slate-300">No qualified teams yet</p>
                <p className="mt-1 text-xs text-slate-500">Link Co-Ed divisions in Cup Controls to calculate seeds.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {seeds.map((sd) => {
                    const comp = checkCoEdTeamCompliance(sd.teamId, db.players, db.championsCup);
                    return (
                      <article key={sd.leagueId} className="rounded-xl border border-white/10 bg-[#090D12] p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-300/20 bg-amber-300/10 font-mono-num text-sm font-bold text-amber-200">
                              {sd.seed}
                            </span>
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-bold text-white">{sd.teamName}</h3>
                              <p className="mt-1 text-[11px] text-slate-400">{sd.divisionDay}</p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full bg-white/5 px-2 py-1 text-[10px] font-semibold text-slate-400">Seed {sd.seed}</span>
                        </div>
                        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-center">
                          <div>
                            <p className="text-[10px] uppercase tracking-wide text-slate-500">Points</p>
                            <p className="mt-1 font-mono-num text-sm font-semibold text-white">{sd.pts}</p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wide text-slate-500">Goal diff</p>
                            <p className="mt-1 font-mono-num text-sm font-semibold text-white">{sd.gd >= 0 ? `+${sd.gd}` : sd.gd}</p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wide text-slate-500">Eligible</p>
                            <p className={`mt-1 font-mono-num text-sm font-semibold ${comp.meetsGenderRatio ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {comp.femaleEligibleCount}/{db.championsCup.minFemaleOnField}
                            </p>
                          </div>
                        </div>
                      </article>
                    );
                  })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-amber-400/20 bg-gradient-to-br from-amber-400/10 to-transparent p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-300/10 text-amber-200">
                <Lock className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Fair-play rules</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {db.championsCup.enforceGenderRatio ? `Co-Ed eligibility requires ${db.championsCup.minFemaleOnField} female players.` : 'Co-Ed eligibility checks are currently off.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">Knockout Bracket</h2>
                <p className="mt-1 text-xs text-slate-400">Record a final score to advance the winning team.</p>
              </div>
              <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-300">
                {finalMatchCount} / {db.championsCup.matches.length} complete
              </span>
            </div>
                {db.championsCup.matches.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/15 bg-[#090D12] px-4 py-10 text-center">
                    <GitBranch className="mx-auto h-7 w-7 text-slate-500" />
                    <p className="mt-3 text-sm font-semibold text-slate-300">Bracket not generated</p>
                    <p className="mt-1 text-xs text-slate-500">Link at least two Co-Ed divisions in Cup Controls to build the knockout bracket.</p>
                    <button type="button" onClick={() => setControlsModalOpen(true)} className="mt-4 min-h-9 rounded-lg border border-amber-300/25 bg-amber-300/10 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-300/15">
                      Open Cup Controls
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {db.championsCup.matches.map((cm) => {
                      const canScore =
                        cm.status !== 'Final' &&
                        !cm.homeTeamId.startsWith('TBD_') &&
                        !cm.awayTeamId.startsWith('TBD_');
                      const sc = cupScores[cm.id] || { home: 2, away: 1 };
                      return (
                        <div key={cm.id} className="rounded-xl border border-white/10 bg-[#090D12] p-3.5 text-xs space-y-2">
                          <div className="flex justify-between text-slate-400">
                            <span className="font-semibold text-amber-300">{cm.bracketSlot}</span>
                            <span>{cm.status}</span>
                          </div>
                          <div className="font-semibold text-white">
                            {cm.homeTeamName} vs {cm.awayTeamName}
                          </div>
                          {cm.status === 'Final' ? (
                            <div className="font-mono-num text-emerald-400 font-bold">
                              Final Score: {cm.homeScore} — {cm.awayScore}
                            </div>
                          ) : canScore ? (
                            <button type="button" onClick={() => setEditingScoreMatchId(cm.id)} className="min-h-9 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950">
                              Enter Score &amp; Advance
                            </button>
                          ) : (
                            <div className="text-[11px] text-slate-500">Awaiting earlier round winner</div>
                          )}
                          <StandardModal
                            open={editingScoreMatchId === cm.id}
                            title={`Finalize ${cm.bracketSlot}`}
                            description="Enter the final score. The winner will advance automatically."
                            onClose={() => setEditingScoreMatchId('')}
                            footer={
                              <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setEditingScoreMatchId('')} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Cancel</button>
                                <button type="button" onClick={() => setConfirmScoreMatchId(cm.id)} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950">
                                  Review Final Score
                                </button>
                              </div>
                            }
                          >
                            <div className="grid grid-cols-2 gap-3">
                              <label className="text-xs text-slate-300">
                                {cm.homeTeamName}
                                <input
                                  type="number"
                                  min={0}
                                  value={sc.home}
                                  onChange={(event) => setCupScores((current) => ({ ...current, [cm.id]: { ...sc, home: Number(event.target.value) } }))}
                                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-center text-sm text-white"
                                />
                              </label>
                              <label className="text-xs text-slate-300">
                                {cm.awayTeamName}
                                <input
                                  type="number"
                                  min={0}
                                  value={sc.away}
                                  onChange={(event) => setCupScores((current) => ({ ...current, [cm.id]: { ...sc, away: Number(event.target.value) } }))}
                                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-center text-sm text-white"
                                />
                              </label>
                            </div>
                          </StandardModal>
                          <StandardModal
                            open={confirmScoreMatchId === cm.id}
                            title="Confirm Final Score"
                            description={`${cm.homeTeamName} ${sc.home} — ${sc.away} ${cm.awayTeamName}. This finalizes the result and advances the winner.`}
                            onClose={() => setConfirmScoreMatchId('')}
                            footer={
                              <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setConfirmScoreMatchId('')} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Go Back</button>
                                <button type="button" onClick={async () => {
                                  const response = await fetch(`/api/super-cup/matches/${cm.id}/result`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ homeScore: sc.home, awayScore: sc.away }),
                                  });
                                  const data = await response.json();
                                  if (response.ok) {
                                    onDatabaseUpdate(data);
                                    setStatusMsg(`${cm.bracketSlot} finalized & winner advanced.`);
                                    setEditingScoreMatchId('');
                                    setConfirmScoreMatchId('');
                                  } else {
                                    setStatusMsg(data.error || 'Could not save Cup match');
                                  }
                                }} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950">
                                  Finalize &amp; Advance
                                </button>
                              </div>
                            }
                          >
                            <p className="text-sm text-slate-200">
                              Confirm {sc.home} — {sc.away} as the final score?
                            </p>
                          </StandardModal>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
        </section>
          </div>
        </div>
  );
}
