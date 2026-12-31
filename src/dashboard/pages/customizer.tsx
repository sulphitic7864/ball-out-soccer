import { useEffect, useRef, useState, type FormEvent } from 'react';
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
  HostingLayoutId,
  LeagueTheme,
} from '../../types.ts';

import type { AdminDashboardPageScope } from '../useAdminDashboardState.tsx';
import { DEFAULT_WHAT_ARE_WE_COPY } from '../../utils/whatAreWeCopy.ts';
import { HOSTING_LAYOUTS } from '../../utils/hostingPlanTiers.ts';
import { HostingLayoutPicker } from '../../components/HostingLayoutPicker.tsx';

export function CustomizerPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Palette, StandardModal, brandAbout, brandBannerEnabled, brandBannerText, brandName, brandRules, brandTagline, brandWaiverDocumentName, brandWaiverDocumentUrl, busy, db, handleApplyColorSwatch, handlePatchLeague, handleSaveBrand, handleWaiverDocumentUpload, setBrandAbout, setBrandBannerEnabled, setBrandBannerText, setBrandName, setBrandRules, setBrandTagline, setBrandWaiverDocumentName, setBrandWaiverDocumentUrl, setWaiverUploadStatus, waiverUploadStatus, waiverUploading } = scope;
  const [whatAreWeCopy, setWhatAreWeCopy] = useState<Record<string, string>>({
    ...DEFAULT_WHAT_ARE_WE_COPY,
    ...db.brand.whatAreWeCopy,
  });
  const [savingWhatAreWeCopy, setSavingWhatAreWeCopy] = useState(false);
  const [whatAreWeCopyStatus, setWhatAreWeCopyStatus] = useState('');
  const [previewingCopy, setPreviewingCopy] = useState(false);
  const [bannerAudience, setBannerAudience] = useState(db.brand.bannerAudience || 'everyone');
  const [bannerAudienceStatus, setBannerAudienceStatus] = useState('');
  const [supportEmailDraft, setSupportEmailDraft] = useState(
    db.brand.supportEmail || 'lifeis2fresh@gmail.com'
  );
  const [supportEmailBusy, setSupportEmailBusy] = useState(false);
  const [supportEmailStatus, setSupportEmailStatus] = useState('');
  const supportEmailInputRef = useRef<HTMLInputElement>(null);
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [pendingSwatch, setPendingSwatch] = useState<{ name: string; primary: string; accent: string } | null>(null);
  const [selectedLeagueId, setSelectedLeagueId] = useState(db.leagues[0]?.id || '');
  const selectedLeague = db.leagues.find((league) => league.id === selectedLeagueId);
  const [selectedLayoutId, setSelectedLayoutId] = useState<HostingLayoutId>(
    selectedLeague?.layoutId || 'classic'
  );
  const [leagueThemeDraft, setLeagueThemeDraft] = useState<LeagueTheme>(
    selectedLeague?.theme || {
      primary: '#10B981',
      secondary: '#059669',
      background: '#090D12',
      surface: '#111821',
      textAccent: '#34D399',
    }
  );
  const [savingLeagueBrand, setSavingLeagueBrand] = useState(false);
  const [leagueBrandStatus, setLeagueBrandStatus] = useState('');
  useEffect(() => {
    if (!db.leagues.some((league) => league.id === selectedLeagueId)) {
      setSelectedLeagueId(db.leagues[0]?.id || '');
    }
  }, [db.leagues, selectedLeagueId]);
  useEffect(() => {
    setSelectedLayoutId(selectedLeague?.layoutId || 'classic');
    setLeagueThemeDraft(selectedLeague?.theme || {
      primary: '#10B981',
      secondary: '#059669',
      background: '#090D12',
      surface: '#111821',
      textAccent: '#34D399',
    });
  }, [selectedLeague?.id, selectedLeague?.layoutId, selectedLeague?.theme]);
  useEffect(() => {
    setWhatAreWeCopy({ ...DEFAULT_WHAT_ARE_WE_COPY, ...db.brand.whatAreWeCopy });
  }, [db.brand.whatAreWeCopy]);
  useEffect(() => {
    setBannerAudience(db.brand.bannerAudience || 'everyone');
  }, [db.brand.bannerAudience]);
  useEffect(() => {
    setSupportEmailDraft(db.brand.supportEmail || 'lifeis2fresh@gmail.com');
  }, [db.brand.supportEmail]);
  const saveSupportEmail = async () => {
    if (!supportEmailInputRef.current?.reportValidity()) return;
    setSupportEmailBusy(true);
    setSupportEmailStatus('');
    try {
      const token = await scope.account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to change the support email.');
      const response = await fetch('/api/brand', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ supportEmail: supportEmailDraft.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save the platform support email.');
      scope.onDatabaseUpdate(data as LeagueDatabase);
      setSupportEmailStatus('Platform support email saved.');
    } catch (error) {
      setSupportEmailStatus(error instanceof Error ? error.message : 'Could not save the platform support email.');
    } finally {
      setSupportEmailBusy(false);
    }
  };
  const saveBannerAudience = async () => {
    setBannerAudienceStatus('');
    try {
      const token = await scope.account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to edit announcements.');
      const response = await fetch('/api/brand', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ bannerAudience }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save announcement audience.');
      scope.onDatabaseUpdate(data as LeagueDatabase);
      setBannerAudienceStatus('Announcement audience saved.');
    } catch (error) {
      setBannerAudienceStatus(error instanceof Error ? error.message : 'Could not save announcement audience.');
    }
  };
  const saveWhatAreWeCopy = async (event: FormEvent) => {
    event.preventDefault();
    setSavingWhatAreWeCopy(true);
    setWhatAreWeCopyStatus('');
    try {
      const token = await scope.account.getToken();
      if (!token) throw new Error('Sign in with the platform-owner account to edit What Are We copy.');
      const response = await fetch('/api/brand', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ whatAreWeCopy }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save What Are We copy.');
      scope.onDatabaseUpdate(data as LeagueDatabase);
      setWhatAreWeCopyStatus('What Are We copy published.');
    } catch (error) {
      setWhatAreWeCopyStatus(error instanceof Error ? error.message : 'Could not save What Are We copy.');
    } finally {
      setSavingWhatAreWeCopy(false);
    }
  };
  const saveLeagueBrand = async () => {
    if (!selectedLeague) return;
    setSavingLeagueBrand(true);
    setLeagueBrandStatus('');
    try {
      const saved = await handlePatchLeague(selectedLeague.id, {
        layoutId: selectedLayoutId,
        theme: leagueThemeDraft,
        primaryColor: leagueThemeDraft.primary,
      });
      setLeagueBrandStatus(saved ? 'League layout and colors saved.' : 'Could not save this league’s branding.');
    } catch (error) {
      setLeagueBrandStatus(error instanceof Error ? error.message : 'Could not save this league’s branding.');
    } finally {
      setSavingLeagueBrand(false);
    }
  };
  const whatAreWeCopySections = Object.keys(DEFAULT_WHAT_ARE_WE_COPY).reduce<Record<string, string[]>>(
    (sections, key) => {
      const section = key.split('.')[0] || 'other';
      sections[section] = [...(sections[section] || []), key];
      return sections;
    },
    {}
  );
  return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-12 rounded-2xl border border-white/10 bg-[#111821] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-white">League Brand Customization</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Preview all ten player-page layouts and apply a layout and five-color theme to any league.
                </p>
              </div>
              <label className="min-w-60 text-xs text-slate-300">
                Choose league
                <select
                  value={selectedLeagueId}
                  onChange={(event) => setSelectedLeagueId(event.target.value)}
                  disabled={db.leagues.length === 0 || savingLeagueBrand}
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-sm text-white disabled:opacity-50"
                >
                  {db.leagues.length === 0 && <option value="">No leagues available</option>}
                  {db.leagues.map((league) => (
                    <option key={league.id} value={league.id}>{league.name}</option>
                  ))}
                </select>
              </label>
            </div>
            {selectedLeague ? (
              <>
                <div className="mt-5">
                  <HostingLayoutPicker
                    layouts={HOSTING_LAYOUTS}
                    selectedLayoutId={selectedLayoutId}
                    onSelect={setSelectedLayoutId}
                    disabled={savingLeagueBrand}
                  />
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {([
                    ['primary', 'Primary'],
                    ['secondary', 'Secondary'],
                    ['background', 'Background'],
                    ['surface', 'Surface / card'],
                    ['textAccent', 'Text / accent'],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="text-xs text-slate-400">{label}
                      <input
                        type="color"
                        value={leagueThemeDraft[key]}
                        onChange={(event) =>
                          setLeagueThemeDraft((current) => ({ ...current, [key]: event.target.value }))
                        }
                        className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#111821] p-1"
                      />
                    </label>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={savingLeagueBrand}
                    onClick={() => void saveLeagueBrand()}
                    className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50"
                  >
                    {savingLeagueBrand ? 'Saving…' : 'Save league branding'}
                  </button>
                  {leagueBrandStatus && <p role="status" className="text-xs text-slate-300">{leagueBrandStatus}</p>}
                </div>
              </>
            ) : (
              <p className="mt-5 rounded-lg border border-white/10 bg-[#090D12] p-4 text-sm text-slate-400">
                Create a league to preview and set its player-page layout and colors here.
              </p>
            )}
          </section>
          <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#111821] p-6">
            <h2 className="font-display text-xl font-bold text-white">Visual Site &amp; Brand Customizer</h2>
            <p className="mt-1 text-xs text-slate-400">Edit site identity, banner, and waiver content in a focused editor.</p>
            <button type="button" onClick={() => setBrandModalOpen(true)} className="mt-4 min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950">
              Edit Brand &amp; Site Text
            </button>
          </div>
          <StandardModal
            open={brandModalOpen}
            title="Edit Brand & Site Text"
            description="Changes are applied to the live site when saved."
            size="wide"
            onClose={() => setBrandModalOpen(false)}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setBrandModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Close</button>
                <button type="submit" form="brand-editor-form" disabled={busy || waiverUploading} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">Save Brand &amp; Site Text Live</button>
              </div>
            }
          >
          <form id="brand-editor-form" onSubmit={handleSaveBrand} className="space-y-4">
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

            <div className="rounded-xl border border-white/10 bg-[#090D12] p-4">
              <label className="block text-xs font-semibold text-slate-200">
                Platform Support Email
                <input
                  ref={supportEmailInputRef}
                  type="email"
                  required
                  maxLength={254}
                  value={supportEmailDraft}
                  onChange={(event) => setSupportEmailDraft(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-sm text-white"
                />
              </label>
              <p className="mt-2 text-xs text-slate-400">
                This address appears in Contact Support links, including the organizer access notice. Support tickets are not forwarded by email.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={supportEmailBusy}
                  onClick={() => void saveSupportEmail()}
                  className="min-h-9 rounded-lg border border-white/15 px-3 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {supportEmailBusy ? 'Saving…' : 'Save support email'}
                </button>
                {supportEmailStatus && <p role="status" className="text-xs text-slate-300">{supportEmailStatus}</p>}
              </div>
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
              <div className="flex flex-wrap items-end gap-3">
                <label className="min-w-48 flex-1 text-xs text-slate-300">Announcement audience
                  <select value={bannerAudience} onChange={(event) => setBannerAudience(event.target.value as typeof bannerAudience)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/15 bg-[#111821] px-3 text-xs text-white">
                    <option value="everyone">Everyone</option>
                    <option value="hosts">Hosts</option>
                    <option value="players">Players</option>
                  </select>
                </label>
                <button type="button" onClick={() => void saveBannerAudience()} className="min-h-10 rounded-lg border border-white/15 px-3 text-xs font-semibold text-white">Save audience</button>
              </div>
              {bannerAudienceStatus && <p role="status" className="text-xs text-slate-300">{bannerAudienceStatus}</p>}
              {brandBannerEnabled && brandBannerText.trim() && (
                <div className="rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-xs text-amber-100">
                  Announcement preview ({bannerAudience}): {brandBannerText}
                </div>
              )}
            </div>

          </form>
          </StandardModal>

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
                  onClick={() => setPendingSwatch(sw)}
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
          <div className="lg:col-span-12 rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
            <h2 className="font-display text-xl font-bold text-white">What Are We page copy</h2>
            <p className="mt-1 text-sm text-slate-400">Edit site copy safely and preview changes before publishing.</p>
            <button type="button" onClick={() => setCopyModalOpen(true)} className="mt-4 min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950">
              Edit What Are We Page Copy
            </button>
          </div>
          <StandardModal
            open={copyModalOpen}
            title="Edit What Are We Page Copy"
            description="Preview your changes before publishing them live."
            size="wide"
            onClose={() => setCopyModalOpen(false)}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCopyModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Close</button>
                <button type="submit" form="what-are-we-copy-form" disabled={savingWhatAreWeCopy} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">
                  {savingWhatAreWeCopy ? 'Publishing…' : 'Publish Copy'}
                </button>
              </div>
            }
          >
          <form
            id="what-are-we-copy-form"
            onSubmit={(event) => void saveWhatAreWeCopy(event)}
            className="space-y-5"
          >
            <div>
              <h2 className="font-display text-2xl font-bold text-white">What Are We page copy</h2>
              <p className="mt-1 max-w-4xl text-sm text-slate-400">
                Edit every text field used on the What Are We overview. Changes are published through the Super-Admin CMS; field names identify the section and should not be changed.
              </p>
            </div>
            <div className="space-y-3">
              {Object.entries(whatAreWeCopySections).map(([section, keys]) => (
                <details key={section} open={section === 'hero' || section === 'audience'} className="rounded-xl border border-white/10 bg-[#090D12] p-4">
                  <summary className="cursor-pointer text-sm font-bold capitalize text-white">
                    {section.replaceAll(/([A-Z])/g, ' $1')}
                  </summary>
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {keys.map((key) => (
                      <label key={key} className="block text-xs font-medium text-slate-300">
                        {key.slice(section.length + 1).replaceAll('.', ' · ')}
                        <textarea
                          rows={whatAreWeCopy[key].length > 140 ? 3 : 1}
                          maxLength={2000}
                          value={whatAreWeCopy[key]}
                          onChange={(inputEvent) =>
                            setWhatAreWeCopy((current) => ({
                              ...current,
                              [key]: inputEvent.target.value,
                            }))
                          }
                          className="mt-1.5 w-full resize-y rounded-lg border border-white/10 bg-[#111821] px-3 py-2 text-sm text-white"
                        />
                      </label>
                    ))}
                  </div>
                </details>
              ))}
            </div>
            <button type="button" onClick={() => setPreviewingCopy((current) => !current)} className="min-h-10 rounded-lg border border-white/15 px-4 text-sm font-semibold text-white">
              {previewingCopy ? 'Hide copy preview' : 'Preview before publishing'}
            </button>
            {previewingCopy && (
              <section aria-label="Unpublished copy preview" className="space-y-3 rounded-xl border border-emerald-400/20 bg-[#090D12] p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Unpublished preview · visible only in this editor</p>
                {Object.entries(whatAreWeCopy).map(([key, value]) => (
                  <div key={key} className="border-b border-white/5 pb-2 last:border-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{key}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-white">{value || '—'}</p>
                  </div>
                ))}
              </section>
            )}
            {whatAreWeCopyStatus && <p role="status" className="text-sm text-slate-300">{whatAreWeCopyStatus}</p>}
          </form>
          </StandardModal>
          <StandardModal
            open={pendingSwatch !== null}
            title="Apply brand colors?"
            description="This updates the site-wide primary and accent colors."
            onClose={() => setPendingSwatch(null)}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPendingSwatch(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300">Cancel</button>
                <button type="button" onClick={() => {
                  if (pendingSwatch) handleApplyColorSwatch(pendingSwatch.primary, pendingSwatch.accent);
                  setPendingSwatch(null);
                }} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950">Apply Colors</button>
              </div>
            }
          >
            {pendingSwatch && <p className="text-sm text-slate-300">Apply <strong className="text-white">{pendingSwatch.name}</strong> across the site?</p>}
          </StandardModal>
        </div>
  );
}
