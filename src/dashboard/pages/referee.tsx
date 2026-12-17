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

export function RefereePage({ scope }: { scope: AdminDashboardPageScope }) {
  const { CheckCircle2, Lock, activeMatch, activeMatchLeague, awayScore, awaySquad, busy, computeMatchClockBreakdown, db, eventPlayerId, eventType, events, getPlayerEligibilityForMatch, handleSubmitMatch, homeScore, homeSquad, loanAppearanceIds, scheduledMatches, setAwayScore, setEventPlayerId, setEventType, setEvents, setHomeScore, setLoanAppearanceIds, setSelectedMatchId } = scope;
  return (
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Pre-Kickoff Check-In & Mobile Scorekeeper
              </h2>
     <p className="text-xs text-slate-400">
                Blocks 4-game loan parent-club locks, red-card suspensions, and playoff anti-ringers.
              </p>
            </div>
            <select
              value={activeMatch?.id || ''}
              onChange={(e) => {
                setSelectedMatchId(e.target.value);
                setEvents([]);
                setLoanAppearanceIds([]);
              }}
              className="min-h-[42px] rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
            >
              {scheduledMatches.map((m) => (
                <option key={m.id} value={m.id}>
                  Wk {m.week}: {m.homeTeamName} vs {m.awayTeamName} · {m.fieldNumber}
                </option>
              ))}
            </select>
          </div>

          {!activeMatch || !activeMatchLeague ? (
            <div className="py-8 text-center text-sm text-slate-400">
              No scheduled matches pending. Generate a schedule in the Leagues tab.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="rounded-xl border border-emerald-500/25 bg-[#090D12] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-emerald-400">
                  Assigned Field: {activeMatch.fieldNumber}
                </span>
                <span className="font-mono-num text-amber-300">
                  {
                    computeMatchClockBreakdown(
                      activeMatch.scheduledTime,
                      activeMatch.firstHalfMins ?? 25,
                      activeMatch.halftimeMins ?? 5,
                      activeMatch.secondHalfMins ?? 25
                    ).timelineLabel
                  }
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  { label: activeMatch.homeTeamName, teamId: activeMatch.homeTeamId, squad: homeSquad },
                  { label: activeMatch.awayTeamName, teamId: activeMatch.awayTeamId, squad: awaySquad },
                ].map((side) => (
                  <div key={side.teamId} className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-sm font-bold text-white">
                        {side.label} — Roster Check
                      </span>
                      {activeMatchLeague.division === 'Co-Ed' && (
                        <span className="text-[11px] font-semibold text-amber-300">
                          Female Rostered: {side.squad.filter((p) => p.gender === 'Female').length} (Min {db.championsCup.minFemaleOnField} on pitch)
                        </span>
                      )}
                    </div>
                    {side.squad.map((p) => {
                      const elig = getPlayerEligibilityForMatch(
                        p,
                        activeMatch,
                        side.teamId,
                        activeMatchLeague,
                        db.transfers
                      );
                      return (
                        <div key={`${side.teamId}_${p.id}`} className="flex items-center justify-between text-xs py-1">
                          <div>
                            <span className="font-semibold text-white">{p.name}</span>
                            <span className="text-slate-500 ml-1">({p.position} · {p.gamesPlayed} GP)</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {elig.eligible ? (
                              <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>{elig.status}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                                <Lock className="h-3.5 w-3.5" />
                                <span>{elig.status}</span>
                              </span>
                            )}
                            {elig.isLoanedIn && elig.eligible && (
                              <label className="inline-flex items-center gap-1 text-[11px] text-amber-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={loanAppearanceIds.includes(p.id)}
                                  onChange={(e) => {
                                    if (e.target.checked) setLoanAppearanceIds((prev) => [...prev, p.id]);
                                    else setLoanAppearanceIds((prev) => prev.filter((id) => id !== p.id));
                                  }}
                                />
                                <span>Played</span>
                              </label>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              <form onSubmit={handleSubmitMatch} className="rounded-xl border border-white/10 bg-[#090D12] p-5 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">{activeMatch.homeTeamName}</label>
                    <input
                      type="number"
                      min={0}
                      value={homeScore}
                      onChange={(e) => setHomeScore(Number(e.target.value))}
                      className="w-full min-h-[46px] rounded-lg border border-white/15 bg-[#111821] text-center font-mono-num text-2xl font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">{activeMatch.awayTeamName}</label>
                    <input
                      type="number"
                      min={0}
                      value={awayScore}
                      onChange={(e) => setAwayScore(Number(e.target.value))}
                      className="w-full min-h-[46px] rounded-lg border border-white/15 bg-[#111821] text-center font-mono-num text-2xl font-bold text-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <select
                    value={eventPlayerId}
                    onChange={(e) => setEventPlayerId(e.target.value)}
                    className="flex-1 min-w-[180px] rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                  >
                    <option value="">Log Goal / Card Player…</option>
                    {[...homeSquad, ...awaySquad].map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as MatchEvent['type'])}
                    className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                  >
                    <option value="Goal">Goal</option>
                    <option value="Yellow">Yellow Card</option>
                    <option value="Red">Red Card (Auto-Suspend)</option>
                    <option value="Foul">Foul</option>
                    <option value="Technical">Technical</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const pl = [...homeSquad, ...awaySquad].find((p) => p.id === eventPlayerId);
                      if (!pl) return;
                      setEvents((prev) => [
                        ...prev,
                        { id: `ev_${Date.now()}`, playerId: pl.id, playerName: pl.name, teamId: pl.teamId, type: eventType },
                      ]);
                    }}
                    className="rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Add
                  </button>
                </div>

                {events.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {events.map((ev) => (
                      <span key={ev.id} className="rounded bg-[#111821] border border-white/10 px-2.5 py-1 text-xs text-slate-200">
                        {ev.type}: {ev.playerName}
                      </span>
                    ))}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] rounded-lg bg-emerald-500 text-sm font-bold text-slate-950 cursor-pointer"
                >
                  Submit Official Match Result
                </button>
              </form>
            </div>
          )}
        </div>
  );
}
