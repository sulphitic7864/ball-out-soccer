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
  return (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Link Divisions & Rules */}
            <div className="lg:col-span-7">
              <button type="button" onClick={() => setControlsModalOpen(true)} className="min-h-11 rounded-lg border border-amber-400/25 bg-[#111821] px-4 text-sm font-semibold text-amber-200 hover:bg-amber-400/10">
                Edit Super Cup Controls
              </button>
            </div>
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

            {/* Live Seeds + Score Advancement */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-3">
                <h3 className="font-display text-xl font-bold text-white">
                  Current Automatic Division Seeds
                </h3>
                <div className="divide-y divide-white/10 text-xs">
                  {computeChampionsCupSeeds(
                    db.championsCup.linkedLeagueIds,
                    db.leagues,
                    db.teams,
                    db.matches
                  ).map((sd) => {
                    const comp = checkCoEdTeamCompliance(sd.teamId, db.players, db.championsCup);
                    return (
                      <div key={sd.leagueId} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">
                            #{sd.seed} {sd.teamName}{' '}
                            <span className="text-slate-400 font-normal">({sd.divisionDay})</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {sd.pts} PTS · GD {sd.gd >= 0 ? `+${sd.gd}` : sd.gd} · Female Eligible:{' '}
                            <span className={comp.meetsGenderRatio ? 'text-emerald-400' : 'text-rose-400'}>
                              {comp.femaleEligibleCount}/{db.championsCup.minFemaleOnField}
                            </span>
                          </div>
                        </div>
                        <span className="font-mono-num text-amber-300 font-semibold">Seed #{sd.seed}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-amber-400/25 bg-[#111821] p-6 space-y-3">
                <h3 className="font-display text-xl font-bold text-white">
                  Score & Advance Cup Knockout Matches
                </h3>
                {db.championsCup.matches.length === 0 ? (
                  <p className="text-xs text-slate-400">Link at least 2 leagues to generate the knockout bracket.</p>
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
            </div>
          </div>
        </div>
  );
}
