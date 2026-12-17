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

export function VenuesPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Edit3, MapPin, Save, Trash2, db, editingCity, editingCityValue, editingVenueId, newCityName, onDatabaseUpdate, section, setEditingCity, setEditingCityValue, setEditingVenueId, setNewCityName, setStatusMsg, setVenueAddress, setVenueCity, setVenueDraft, setVenueFieldsText, setVenueIndoorOutdoor, setVenueName, setVenueNeighborhood, setVenueSurface, venueAddress, venueCity, venueDraft, venueFieldsText, venueIndoorOutdoor, venueName, venueNeighborhood, venueSurface, venueUtilization } = scope;
  return (
        <div className="space-y-6">
          <section className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold text-white">Multi-Season Venue Utilization</h2>
              <p className="mt-1 text-xs text-slate-400">
                Compare booked matches, occupancy, sell-outs, and the observed registration span by field, weekday, and kickoff across seasons.
       </p>
            </div>
            {venueUtilization.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-[#090D12] p-4 text-sm text-slate-400">
                Venue utilization will appear after matches are scheduled.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[880px] text-left text-xs">
                  <thead className="bg-[#090D12] text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Venue / field</th>
                      <th className="px-3 py-2.5 font-semibold">Day / kickoff</th>
                      <th className="px-3 py-2.5 font-semibold">Seasons</th>
                      <th className="px-3 py-2.5 font-semibold">Matches</th>
                      <th className="px-3 py-2.5 font-semibold">Occupancy</th>
                      <th className="px-3 py-2.5 font-semibold">Sell-outs</th>
                      <th className="px-3 py-2.5 font-semibold">Avg. registration span</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {venueUtilization.slice(0, 30).map((row, index) => (
                      <tr key={`${row.venue}-${row.field}-${row.day}-${row.time}-${index}`}>
                        <td className="px-3 py-2.5 text-white">
                          <span className="font-semibold">{row.venue}</span>
                          <span className="ml-2 text-slate-400">{row.field}</span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">{row.day} · {row.time}</td>
                        <td className="px-3 py-2.5 text-slate-300">{row.seasons}</td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {row.matches}{row.cancelled > 0 ? ` (${row.cancelled} cancelled)` : ''}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">{row.fillRate.toFixed(0)}%</td>
                        <td className="px-3 py-2.5 text-amber-300">{row.sellouts} / {row.seasons}</td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {row.averageFillHours === undefined
                            ? 'Insufficient registration timestamps'
                            : `${row.averageFillHours.toFixed(1)} hours`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[10px] text-slate-500">
              Registration span is measured from the earliest to latest recorded registration completion for sold-out seasons; older records without timestamps are excluded.
            </p>
          </section>

          {/* Free-Text City Manager */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Multi-City Manager ({db.cities.length})
                </h2>
                <p className="text-xs text-slate-400">
                  Add, rename, or remove cities anytime. Changes automatically sync to all fields, leagues, and homepage filters.
                </p>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newCityName.trim()) return;
                  const r = await fetch('/api/cities', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: newCityName.trim() }),
                  });
                  if (r.ok) {
                    onDatabaseUpdate(await r.json());
                    setNewCityName('');
                    setStatusMsg(`City "${newCityName.trim()}" added.`);
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  required
                  placeholder="Type City Name (e.g. Toronto)"
                  value={newCityName}
                  onChange={(e) => setNewCityName(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Add City
                </button>
              </form>
            </div>

            {db.cities.length === 0 ? (
              <p className="text-xs text-slate-500">
                No cities pre-loaded. Cities are created automatically when you add a venue/league or add one above.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {db.cities.map((c) => (
                  <div
                    key={c}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#090D12] px-3 py-1.5 text-xs text-white"
                  >
                    {editingCity === c ? (
                      <>
                        <input
                          type="text"
                          value={editingCityValue}
                          onChange={(e) => setEditingCityValue(e.target.value)}
                          className="w-28 rounded border border-white/20 bg-[#111821] px-2 py-0.5 text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await fetch('/api/cities', {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ oldName: c, newName: editingCityValue }),
                            });
                            if (r.ok) {
                              onDatabaseUpdate(await r.json());
                              setEditingCity('');
                              setStatusMsg(`Renamed city "${c}" to "${editingCityValue}".`);
                            }
                          }}
                          className="text-emerald-400 font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                      </>
                    ) : (
                      <>
                        <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                        <span className="font-semibold">{c}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCity(c);
                            setEditingCityValue(c);
                          }}
                          className="text-slate-400 hover:text-white cursor-pointer"
                          title="Rename City"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await fetch(`/api/cities/${encodeURIComponent(c)}`, { method: 'DELETE' });
                            if (r.ok) onDatabaseUpdate(await r.json());
                          }}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          title="Delete City"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#111821] divide-y divide-white/10">
              <div className="p-5 flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-white">
                  Active Fields &amp; Venues ({db.venues.length})
                </h2>
                <span className="text-[11px] text-slate-400">All fields &amp; locations editable</span>
              </div>

              {db.venues.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No pre-loaded venues. Type a field/venue manually on the right or directly inside the Create League builder.
                </div>
              ) : (
                db.venues.map((v) => {
                  const isEditingVen = editingVenueId === v.id;
                  return (
                    <div key={v.id} className="p-5 space-y-3 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white">
                            {v.name} <span className="text-emerald-400 font-normal">· {v.city}</span>
                          </div>
                          <div className="text-slate-400">
                            {v.indoorOutdoor || 'Outdoor Turf'} · {v.neighborhood} · {v.address}
                          </div>
                          <div className="font-mono-num text-amber-300 mt-0.5">{v.fields.join(' · ')}</div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingVen) {
                                setEditingVenueId('');
                              } else {
                                setEditingVenueId(v.id);
                                setVenueDraft({
                                  name: v.name,
                                  city: v.city,
                                  address: v.address,
                                  neighborhood: v.neighborhood,
                                  indoorOutdoor: v.indoorOutdoor || 'Outdoor Turf',
                                  surface: v.surface,
                                  mapsUrl: v.mapsUrl,
                                  fieldsText: v.fields.join(', '),
                                });
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-300 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>{isEditingVen ? 'Cancel' : 'Edit Field / Location'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await fetch(`/api/venues/${v.id}`, { method: 'DELETE' });
                              if (r.ok) {
                                onDatabaseUpdate(await r.json());
                                setStatusMsg(`Removed venue "${v.name}".`);
                              }
                            }}
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditingVen && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const fieldsArr = (venueDraft.fieldsText || '')
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const r = await fetch(`/api/venues/${v.id}`, {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                name: venueDraft.name,
                                city: venueDraft.city,
                                address: venueDraft.address,
                                neighborhood: venueDraft.neighborhood,
                                indoorOutdoor: venueDraft.indoorOutdoor,
                                surface: venueDraft.surface,
                                mapsUrl: venueDraft.mapsUrl,
                                fields: fieldsArr.length > 0 ? fieldsArr : ['Turf 1'],
                              }),
                            });
                            if (r.ok) {
                              onDatabaseUpdate(await r.json());
                              setEditingVenueId('');
                              setStatusMsg(`Updated venue "${venueDraft.name}" (${venueDraft.city}).`);
                            }
                          }}
                          className="rounded-xl border border-emerald-500/30 bg-[#090D12] p-3.5 space-y-2.5"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              required
                              placeholder="Field / Venue Name"
                              value={venueDraft.name || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, name: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="City"
                              value={venueDraft.city || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, city: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              required
                              placeholder="Street Address"
                              value={venueDraft.address || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, address: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              placeholder="Neighborhood / Area"
                              value={venueDraft.neighborhood || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, neighborhood: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <select
                              value={venueDraft.indoorOutdoor || 'Outdoor Turf'}
                              onChange={(e) =>
                                setVenueDraft((p) => ({
                                  ...p,
                                  indoorOutdoor: e.target.value as Venue['indoorOutdoor'],
                                }))
                              }
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            >
                              <option value="Outdoor Turf">Outdoor Turf</option>
                              <option value="Indoor Dome">Indoor Dome</option>
                              <option value="Outdoor Grass">Outdoor Grass</option>
                            </select>
                            <input
                              type="text"
                              placeholder="Surface (e.g. FIFA Synthetic Turf)"
                              value={venueDraft.surface || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, surface: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              placeholder="Pitch / Field Numbers (comma-separated)"
                              value={venueDraft.fieldsText || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, fieldsText: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                            <input
                              type="text"
                              placeholder="Google Maps Link"
                              value={venueDraft.mapsUrl || ''}
                              onChange={(e) => setVenueDraft((p) => ({ ...p, mapsUrl: e.target.value }))}
                              className="rounded-lg border border-white/15 bg-[#111821] px-2.5 py-1.5 text-white"
                            />
                          </div>
                          <button
                            type="submit"
                            className="rounded-lg bg-emerald-500 px-4 py-1.5 font-semibold text-slate-950 cursor-pointer"
                          >
                            Save Venue &amp; Location Changes
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await fetch('/api/venues', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    city: venueCity,
                    name: venueName,
                    address: venueAddress,
                    neighborhood: venueNeighborhood || venueCity,
                    indoorOutdoor: venueIndoorOutdoor,
                    surface: venueSurface,
                    fields: venueFieldsText.split(',').map((s) => s.trim()).filter(Boolean),
                  }),
                });
                const data = await r.json();
                if (r.ok) {
                  onDatabaseUpdate(data);
                  setVenueName('');
                  setVenueAddress('');
                  setVenueCity('');
                  setVenueNeighborhood('');
                  setStatusMsg(`Added field venue "${venueName}" in ${venueCity}.`);
                } else {
                  setStatusMsg(data.error || 'Could not add venue');
                }
              }}
              className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-3 self-start"
            >
              <h3 className="font-display text-xl font-bold text-white">Add Custom Turf Venue</h3>
              <input
                type="text"
                required
                placeholder="City (e.g. Toronto, Ottawa, Mississauga)"
                value={venueCity}
                onChange={(e) => setVenueCity(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Venue / Field Name (Type Manually)"
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Street Address"
                value={venueAddress}
                onChange={(e) => setVenueAddress(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Neighborhood / Area"
                  value={venueNeighborhood}
                  onChange={(e) => setVenueNeighborhood(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <select
                  value={venueIndoorOutdoor}
                  onChange={(e) => setVenueIndoorOutdoor(e.target.value as Venue['indoorOutdoor'])}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                >
                  <option value="Outdoor Turf">Outdoor Turf</option>
                  <option value="Indoor Dome">Indoor Dome</option>
                  <option value="Outdoor Grass">Outdoor Grass</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Surface Type"
                  value={venueSurface}
                  onChange={(e) => setVenueSurface(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="Field #s (Turf 1, Turf 2)"
                  value={venueFieldsText}
                  onChange={(e) => setVenueFieldsText(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[40px] rounded-lg bg-emerald-500 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Save Custom Venue
              </button>
            </form>
          </div>
        </div>
  );
}
