import { useEffect, useMemo, useState } from 'react';
import type { HostSetupProfile, HostingLayoutId, LeagueDatabase } from '../../types.ts';
import { HOSTING_LAYOUTS, HOSTING_PLAN_TIER_DETAILS } from '../../utils/hostingPlanTiers.ts';
import { HostingLayoutPicker } from '../../components/HostingLayoutPicker.tsx';

interface AdminPreviewPageProps {
  db: LeagueDatabase;
}

function hostLabel(profile: HostSetupProfile): string {
  return profile.adminName || profile.brandName || profile.leagueName || profile.userId;
}

export function AdminPreviewPage({ db }: AdminPreviewPageProps) {
  const [selectedHostId, setSelectedHostId] = useState(db.hostProfiles[0]?.userId || '');
  const hostProfile = db.hostProfiles.find((profile) => profile.userId === selectedHostId);
  const hostLeagues = useMemo(
    () => db.leagues.filter((league) => league.ownerUserId === selectedHostId),
    [db.leagues, selectedHostId]
  );
  const [selectedLeagueId, setSelectedLeagueId] = useState(hostLeagues[0]?.id || '');
  const selectedLeague = hostLeagues.find((league) => league.id === selectedLeagueId);
  const [previewLayoutId, setPreviewLayoutId] = useState<HostingLayoutId>(
    selectedLeague?.layoutId || 'classic'
  );

  useEffect(() => {
    if (!db.hostProfiles.some((profile) => profile.userId === selectedHostId)) {
      setSelectedHostId(db.hostProfiles[0]?.userId || '');
    }
  }, [db.hostProfiles, selectedHostId]);

  useEffect(() => {
    setSelectedLeagueId(hostLeagues[0]?.id || '');
  }, [selectedHostId, hostLeagues]);

  useEffect(() => {
    setPreviewLayoutId(selectedLeague?.layoutId || 'classic');
  }, [selectedLeague?.id, selectedLeague?.layoutId]);

  const subscription = db.hostingSubscriptions.find(
    (entry) =>
      entry.userId === selectedHostId &&
      entry.status === 'active' &&
      (!entry.startsAt || Date.parse(entry.startsAt) <= Date.now()) &&
      (!entry.expiresAt && !entry.currentPeriodEnd
        ? true
        : Date.parse(entry.expiresAt || entry.currentPeriodEnd || '') > Date.now())
  );
  const activePlan = db.hostingPlans.find((plan) => plan.id === subscription?.planId);
  const activeLeagues = hostLeagues.filter((league) => league.status !== 'COMPLETED');
  const activeLeagueIds = new Set(activeLeagues.map((league) => league.id));
  const teams = db.teams.filter(
    (team) => activeLeagueIds.has(team.leagueId) && !team.registrationUnavailable && !team.registrationCancelledAt
  );
  const teamIds = new Set(teams.map((team) => team.id));
  const players = db.players.filter(
    (player) => activeLeagueIds.has(player.leagueId) && teamIds.has(player.teamId) && !player.registrationCancelledAt
  );
  const assignedLayoutFeatures = activePlan
    ? (db.hostingFeatures || []).filter(
        (feature) => feature.id.startsWith('layout-') && feature.planIds.includes(activePlan.id)
      )
    : [];
  const availableLayouts = activePlan
    ? assignedLayoutFeatures.length
      ? HOSTING_LAYOUTS.filter((layout) =>
          assignedLayoutFeatures.some((feature) => feature.id === `layout-${layout.id}`)
        )
      : HOSTING_LAYOUTS.slice(0, activePlan.uiLayouts || HOSTING_PLAN_TIER_DETAILS[activePlan.id].uiLayouts)
    : [];
  const renewalDate = subscription?.currentPeriodEnd || subscription?.expiresAt;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-violet-300/20 bg-violet-300/5 p-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-violet-200">Read-only preview</p>
          <h2 className="mt-1 font-display text-2xl font-bold text-white">Organizer Admin</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-300">
            This is the host-facing workspace: event setup, roster and payment status, schedules, brand customization, support, and billing. Preview changes here do not affect a live league.
          </p>
        </div>
        <label className="min-w-60 text-xs text-slate-300">
          Preview host
          <select
            value={selectedHostId}
            onChange={(event) => setSelectedHostId(event.target.value)}
            disabled={db.hostProfiles.length === 0}
            className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white disabled:opacity-50"
          >
            {db.hostProfiles.length === 0 && <option value="">No organizer profiles yet</option>}
            {db.hostProfiles.map((profile) => (
              <option key={profile.userId} value={profile.userId}>{hostLabel(profile)}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: 'Active events', value: `${activeLeagues.length} / ${activePlan?.maxEvents ?? '—'}` },
          { label: 'Teams', value: `${teams.length} / ${activePlan?.maxTeams ?? '—'}` },
          { label: 'Players', value: `${players.length} / ${activePlan?.maxPlayers ?? '—'}` },
          { label: 'Plan', value: activePlan?.name || 'No active plan' },
          { label: 'Billing renewal', value: renewalDate ? new Date(renewalDate).toLocaleDateString() : 'Not scheduled' },
        ].map((metric) => (
          <article key={metric.label} className="rounded-xl border border-white/10 bg-[#111821] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{metric.label}</p>
            <p className="mt-2 truncate text-lg font-bold text-white">{metric.value}</p>
          </article>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <nav aria-label="Organizer admin preview menu" className="rounded-2xl border border-white/10 bg-[#111821] p-4">
          <p className="px-2 pb-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {hostProfile ? hostLabel(hostProfile) : 'Organizer workspace'}
          </p>
          {[
            'Overview',
            'Events & competitions',
            'Roster & payments',
            'Schedules & scores',
            'Brand customization',
            'Support inbox',
            'Billing & plan usage',
          ].map((item, index) => (
            <div
              key={item}
              className={`mb-1 rounded-lg px-3 py-2.5 text-xs font-semibold ${
                index === 0 ? 'bg-emerald-500/10 text-emerald-200' : 'text-slate-400'
              }`}
            >
              {item}
            </div>
          ))}
        </nav>

        <div className="space-y-4">
          <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-white">Brand customization</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Organizers choose only layouts included in their active plan.
                </p>
              </div>
              <label className="min-w-52 text-xs text-slate-300">
                Preview competition
                <select
                  value={selectedLeagueId}
                  onChange={(event) => setSelectedLeagueId(event.target.value)}
                  disabled={hostLeagues.length === 0}
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white disabled:opacity-50"
                >
                  {hostLeagues.length === 0 && <option value="">No competitions yet</option>}
                  {hostLeagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-4">
              <HostingLayoutPicker
                layouts={availableLayouts}
                selectedLayoutId={previewLayoutId}
                onSelect={setPreviewLayoutId}
              />
            </div>
            <p role="status" className="mt-3 text-xs text-slate-400">
              {selectedLeague
                ? `Previewing ${selectedLeague.name}; the live layout remains ${selectedLeague.layoutId || 'Classic'} until the host saves a change in their workspace.`
                : 'Layout selection is preview-only here; no host settings are changed.'}
            </p>
          </section>

          <section className="grid gap-3 md:grid-cols-2">
            {[
              ['Event setup', 'Create Soccer, Basketball, or Volleyball leagues, tournaments, and pickup runs.'],
              ['Roster & payments', 'Review free agents, full teams, split payments, on-call players, and payment status.'],
              ['Schedule & scores', 'Manage fixtures, results, standings, and sport-specific match details.'],
              ['Support & billing', 'Resolve player tickets, contact platform support, and review plan usage and renewal.'],
            ].map(([title, description]) => (
              <article key={title} className="rounded-xl border border-white/10 bg-[#111821] p-4">
                <h3 className="text-sm font-bold text-white">{title}</h3>
                <p className="mt-1 text-xs text-slate-400">{description}</p>
              </article>
            ))}
          </section>
        </div>
      </div>
    </section>
  );
}
