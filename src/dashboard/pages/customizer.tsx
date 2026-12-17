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

export function CustomizerPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Palette, Save, Trophy, brandAbout, brandBannerEnabled, brandBannerText, brandName, brandRules, brandTagline, brandWaiverDocumentName, brandWaiverDocumentUrl, busy, db, handleApplyColorSwatch, handleSaveBrand, handleWaiverDocumentUpload, setBrandAbout, setBrandBannerEnabled, setBrandBannerText, setBrandName, setBrandRules, setBrandTagline, setBrandWaiverDocumentName, setBrandWaiverDocumentUrl, setWaiverUploadStatus, waiverUploadStatus, waiverUploading } = scope;
  return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveBrand} className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Palette className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-2xl font-bold text-white">
                Visual Site & Brand Customizer
           </h2>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Website / Brand Name</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Hero Headline / Tagline</label>
              <input
                type="text"
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Homepage About Description</label>
              <textarea
                rows={2}
                value={brandAbout}
                onChange={(e) => setBrandAbout(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Waiver & League Rules Summary</label>
              <textarea
                rows={2}
                value={brandRules}
                onChange={(e) => setBrandRules(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2">
              <label className="block text-xs font-semibold text-slate-200">Waiver Document (PDF, max 10 MB)</label>
              <input
                type="file"
                accept="application/pdf,.pdf"
                disabled={waiverUploading}
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  input.value = '';
                  if (file) void handleWaiverDocumentUpload(file);
                }}
                className="w-full text-xs text-slate-300 file:mr-2 file:rounded-md file:border-0 file:bg-emerald-500 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-950"
              />
              {waiverUploading && <p className="text-xs text-amber-300">Uploading waiver PDF…</p>}
              {waiverUploadStatus && <p role="status" className="text-xs text-slate-300">{waiverUploadStatus}</p>}
              {brandWaiverDocumentUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    href={brandWaiverDocumentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-emerald-300 underline"
                  >
                    Read {brandWaiverDocumentName || 'current waiver document'}
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setBrandWaiverDocumentUrl('');
                      setBrandWaiverDocumentName('');
                      setWaiverUploadStatus('Document removed from the site. Save Brand & Site Text Live to apply.');
                    }}
                    className="text-xs text-rose-300 underline"
                  >
                    Remove document
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-[#090D12] p-4 space-y-2.5">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandBannerEnabled}
                  onChange={(e) => setBrandBannerEnabled(e.target.checked)}
                />
                <span>Show Site-Wide Pre-Season / Testing Banner</span>
              </label>
              <input
                type="text"
                value={brandBannerText}
                onChange={(e) => setBrandBannerText(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-amber-200"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-emerald-500 px-6 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
            >
              Save Brand & Site Text Live
            </button>
          </form>

          <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4 self-start">
            <h3 className="font-display text-xl font-bold text-white">One-Click Brand Color Swatches</h3>
            <p className="text-xs text-slate-400">
              Switch primary and accent colors across headers, buttons, and highlights instantly.
            </p>
            <div className="space-y-3">
              {[
                { name: 'Emerald Pitch & Trophy Gold (Default)', primary: '#10B981', accent: '#F59E0B' },
                { name: 'Electric Cyan & Obsidian', primary: '#06B6D4', accent: '#38BDF8' },
                { name: 'Matchday Lime & Amber', primary: '#84CC16', accent: '#FBBF24' },
                { name: 'Crimson Cup & Gold', primary: '#F43F5E', accent: '#F59E0B' },
              ].map((sw) => (
                <button
                  key={sw.name}
                  type="button"
                  onClick={() => handleApplyColorSwatch(sw.primary, sw.accent)}
                  className={`w-full rounded-xl border p-3.5 flex items-center justify-between text-left cursor-pointer ${
                    db.brand.primaryColor === sw.primary
                      ? 'border-white bg-white/10'
                      : 'border-white/10 bg-[#090D12] hover:border-white/25'
                  }`}
                >
                  <span className="text-xs font-semibold text-white">{sw.name}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-5 w-5 rounded" style={{ backgroundColor: sw.primary }} />
                    <span className="h-5 w-5 rounded" style={{ backgroundColor: sw.accent }} />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
  );
}
