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

export function PlansPage({ scope }: { scope: AdminDashboardPageScope }) {
  const {
    handleSaveHostingPlans,
    hostingPlansDraft,
    hostingFeaturesDraft,
    savingHostingPlans,
    updateHostingPlan,
    updateHostingFeature,
  } = scope;
  return (
        <section className="space-y-5 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
    <div>
            <h2 className="font-display text-2xl font-bold text-white">Organizer Plans &amp; Pricing</h2>
            <p className="mt-1 text-sm text-slate-400">
              Configure the public CAD prices for each billing option. Prices are displayed on Plans &amp; Pricing.
              Checkout is not enabled until its payment flow is configured.
            </p>
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            {hostingPlansDraft.map((plan) => (
              <article key={plan.id} className="space-y-4 rounded-xl border border-white/10 bg-[#090D12] p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-lg font-bold text-white">{plan.name}</h3>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={plan.active}
                      onChange={(event) => updateHostingPlan(plan.id, { active: event.target.checked })}
                    />
                    Public
                  </label>
                </div>
                <label className="block text-xs text-slate-400">
                  Plan name
                  <input
                    value={plan.name}
                    maxLength={80}
                    onChange={(event) => updateHostingPlan(plan.id, { name: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Description
                  <textarea
                    value={plan.description}
                    maxLength={500}
                    onChange={(event) => updateHostingPlan(plan.id, { description: event.target.value })}
                    rows={2}
                    className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['monthlyPriceCad', 'Monthly'],
                    ['perSeasonPriceCad', 'Per season'],
                    ['perEventPriceCad', 'Per event'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-slate-400">
                      {label} CAD
                      <input
                        type="number"
                        min="0"
                        max="100000"
                        step="0.01"
                        value={plan[field] ?? ''}
                        onChange={(event) => {
                          const raw = event.target.value;
                          updateHostingPlan(plan.id, { [field]: raw === '' ? null : Number(raw) });
                        }}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['maxEvents', 'Active events'],
                    ['maxTeams', 'Teams'],
                    ['maxPlayers', 'Players'],
                    ['uiLayouts', 'UI layouts'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs text-slate-400">
                      {label}
                      <input
                        type="number"
                        min="0"
                        max={field === 'uiLayouts' ? 10 : 10000}
                        value={plan[field] ?? ''}
                        placeholder="Unlimited"
                        onChange={(event) => {
                          const raw = event.target.value;
                          updateHostingPlan(plan.id, { [field]: raw === '' ? null : Number(raw) });
                        }}
                        className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-2 py-2 text-sm text-white"
                      />
                    </label>
                  ))}
                </div>
                <label className="block text-xs text-slate-400">
                  Platform fee
                  <input
                    value={plan.platformFee || ''}
                    maxLength={80}
                    onChange={(event) => updateHostingPlan(plan.id, { platformFee: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Annual perk
                  <input
                    value={plan.annualPerk || ''}
                    maxLength={160}
                    onChange={(event) => updateHostingPlan(plan.id, { annualPerk: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Features (one per line)
                  <textarea
                    value={plan.features.join('\n')}
                    onChange={(event) =>
                      updateHostingPlan(plan.id, {
                        features: event.target.value.split('\n').map((feature) => feature.trim()).filter(Boolean),
                      })
                    }
                    rows={4}
                    className="mt-1 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                  />
                </label>
              </article>
            ))}
          </div>
          {hostingFeaturesDraft.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-[#090D12] text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Feature</th>
                    {hostingPlansDraft.map((plan) => (
                      <th key={plan.id} className="px-4 py-3 text-center">{plan.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {hostingFeaturesDraft.map((feature) => (
                    <tr key={feature.id}>
                      <td className="px-4 py-3">
                        <strong className="block text-white">{feature.title}</strong>
                        <span className="mt-1 block text-xs text-slate-400">{feature.description}</span>
                      </td>
                      {hostingPlansDraft.map((plan) => (
                        <td key={plan.id} className="px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={feature.planIds.includes(plan.id)}
                            onChange={(event) => updateHostingFeature(feature.id, plan.id, event.target.checked)}
                            className="h-4 w-4 accent-emerald-500"
                            aria-label={`${feature.title} included in ${plan.name}`}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button
            type="button"
            disabled={savingHostingPlans}
            onClick={() => void handleSaveHostingPlans()}
            className="min-h-11 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {savingHostingPlans ? 'Saving…' : 'Save organizer plans'}
          </button>
        </section>
  );
}
