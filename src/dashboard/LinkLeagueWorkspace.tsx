import React, { useEffect, useMemo, useState } from 'react';
import { LogOut, Plus, Trash2 } from 'lucide-react';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import type {
  HostSport,
  LeagueDatabase,
  LeagueLinkSubscription,
} from '../types.ts';

interface LinkLeagueWorkspaceProps {
  db: LeagueDatabase;
  subscription?: LeagueLinkSubscription;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
  onSignOut: () => void;
  onBrowseLeagues: () => void;
}

interface ScheduleDraft {
  week: string;
  homeTeamName: string;
  awayTeamName: string;
  scheduledDate: string;
  scheduledTime: string;
  fieldNumber: string;
}

interface ApiResult {
  error?: string;
  db?: LeagueDatabase;
  profile?: LeagueDatabase['hostProfiles'][number];
}

const emptyScheduleDraft = (): ScheduleDraft => ({
  week: '1',
  homeTeamName: '',
  awayTeamName: '',
  scheduledDate: '',
  scheduledTime: '',
  fieldNumber: '',
});

export const LinkLeagueWorkspace: React.FC<LinkLeagueWorkspaceProps> = ({
  db,
  subscription,
  onDatabaseUpdate,
  onSignOut,
  onBrowseLeagues,
}) => {
  const auth = useAppAuth();
  const profile = db.hostProfiles.find((entry) => entry.userId === auth.userId);
  const league = db.leagues.find(
    (entry) =>
      entry.ownerUserId === auth.userId &&
      (!subscription?.leagueId || entry.id === subscription.leagueId)
  );
  const leagueMatches = useMemo(
    () =>
      db.matches
        .filter((match) => match.leagueId === league?.id)
        .sort((left, right) =>
          `${left.scheduledDate} ${left.scheduledTime}`.localeCompare(
            `${right.scheduledDate} ${right.scheduledTime}`
          )
        ),
    [db.matches, league?.id]
  );
  const [adminName, setAdminName] = useState('');
  const [leagueName, setLeagueName] = useState('');
  const [setupCity, setSetupCity] = useState('');
  const [leagueTitle, setLeagueTitle] = useState('');
  const [leagueCity, setLeagueCity] = useState('');
  const [venueName, setVenueName] = useState('');
  const [sport, setSport] = useState<HostSport>('soccer');
  const [description, setDescription] = useState('');
  const [registrationUrl, setRegistrationUrl] = useState('');
  const [scheduleDrafts, setScheduleDrafts] = useState<ScheduleDraft[]>([emptyScheduleDraft()]);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!profile) return;
    setAdminName(profile.adminName || '');
    setLeagueName(profile.leagueName || '');
    setSetupCity(profile.city || '');
    setSport(profile.primarySport || 'soccer');
  }, [profile]);

  useEffect(() => {
    if (!league) return;
    setLeagueTitle(league.name);
    setLeagueCity(league.city);
    setDescription(league.description || '');
    setRegistrationUrl(league.externalRegistrationUrl || '');
    setVenueName(league.locationName.split('·').pop()?.trim() || '');
    setSport(league.sport || 'soccer');
  }, [league]);

  useEffect(() => {
    setScheduleDrafts(
      leagueMatches.length
        ? leagueMatches.map((match) => ({
            week: String(match.week),
            homeTeamName: match.homeTeamName,
            awayTeamName: match.awayTeamName,
            scheduledDate: match.scheduledDate,
            scheduledTime: match.scheduledTime,
            fieldNumber: match.fieldNumber,
          }))
        : [emptyScheduleDraft()]
    );
  }, [leagueMatches]);

  const makeRequest = async (
    path: string,
    body: Record<string, unknown>,
    method = 'POST'
  ): Promise<ApiResult> => {
    const token = await auth.getToken();
    if (!token) throw new Error('Your organizer session has expired. Sign in again.');
    const response = await fetch(path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const result = (await response.json()) as ApiResult;
    if (!response.ok) throw new Error(result.error || 'The Link Your League request could not be completed.');
    if (result.db) onDatabaseUpdate(result.db);
    return result;
  };

  const handleSetup = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('setup');
    setFeedback('');
    try {
      const result = await makeRequest('/api/hosting/setup', {
        adminName: adminName.trim(),
        leagueName: leagueName.trim(),
        organizationType: 'personal',
        primarySport: sport,
        defaultMode: 'league',
        organizerHandle: leagueName.trim(),
        city: setupCity.trim(),
      });
      if (!result.profile?.setupCompletedAt) {
        throw new Error('Your organizer profile was not confirmed by the server.');
      }
      setFeedback('Organizer profile saved. Next, create your public league page.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not save your organizer profile.');
    } finally {
      setBusy('');
    }
  };

  const handleCreateLeague = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('league');
    setFeedback('');
    try {
      const result = await makeRequest('/api/leagues', {
        name: leagueTitle.trim(),
        city: leagueCity.trim(),
        venueName: venueName.trim(),
        sport,
        description: description.trim(),
        externalRegistrationUrl: registrationUrl.trim(),
        hostEmail: auth.email,
        managedByBallOut: false,
        visibility: 'public',
        leagueType: 'League',
        competitionStructure: 'league-only',
        status: 'OPEN',
        maxTeams: 0,
      });
      const createdLeague = result.db?.leagues.find(
        (entry) => entry.ownerUserId === auth.userId && entry.name === leagueTitle.trim()
      );
      if (!createdLeague) throw new Error('The league was created, but its public page could not be loaded.');
      setFeedback('Public league page created. Add and publish your schedule below.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not create your public league page.');
    } finally {
      setBusy('');
    }
  };

  const handleSaveLeagueDetails = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!league) return;
    setBusy('details');
    setFeedback('');
    try {
      await makeRequest(`/api/leagues/${league.id}`, {
        name: leagueTitle.trim(),
        city: leagueCity.trim(),
        description: description.trim(),
        externalRegistrationUrl: registrationUrl.trim(),
        venueName: venueName.trim(),
      }, 'PATCH');
      setFeedback('League details and external registration link saved.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not save league details.');
    } finally {
      setBusy('');
    }
  };

  const handleSaveSchedule = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!league) return;
    setBusy('schedule');
    setFeedback('');
    try {
      await makeRequest(`/api/hosting/league-links/${league.id}/schedule`, {
        fixtures: scheduleDrafts.map((fixture) => ({
          ...fixture,
          week: Number(fixture.week),
        })),
      }, 'PUT');
      setFeedback('Schedule published. Public listings now show these games.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not publish your schedule.');
    } finally {
      setBusy('');
    }
  };

  const updateScheduleDraft = (index: number, field: keyof ScheduleDraft, value: string) => {
    setScheduleDrafts((current) =>
      current.map((draft, draftIndex) =>
        draftIndex === index ? { ...draft, [field]: value } : draft
      )
    );
  };

  const className =
    'min-h-10 w-full rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-white';

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">
            Link Your League
          </p>
          <h1 className="mt-2 font-display text-3xl font-extrabold text-white">
            Schedule-only workspace
          </h1>
          <p className="mt-2 text-sm text-slate-400">{auth.email}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-white/5"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </header>

      <section className="rounded-2xl border border-emerald-300/20 bg-emerald-300/5 p-5">
        <h2 className="font-display text-xl font-bold text-white">Your monthly Link Your League subscription is active</h2>
        <p className="mt-2 text-sm text-slate-300">
          Create one public league page, publish its schedule, and send players to your own website to register or pay.
          This subscription does not include rosters, registrations, or other organizer tools.
        </p>
      </section>

      {!profile?.setupCompletedAt ? (
        <form onSubmit={(event) => void handleSetup(event)} className="space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div>
            <h2 className="font-display text-xl font-bold text-white">Organizer details</h2>
            <p className="mt-1 text-sm text-slate-400">Set the contact and league name shown with your schedule.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-400">Administrator name
              <input required maxLength={100} value={adminName} onChange={(event) => setAdminName(event.target.value)} className={className} />
            </label>
            <label className="text-xs text-slate-400">League / organizer name
              <input required maxLength={100} value={leagueName} onChange={(event) => setLeagueName(event.target.value)} className={className} />
            </label>
            <label className="text-xs text-slate-400">City
              <input required maxLength={100} value={setupCity} onChange={(event) => setSetupCity(event.target.value)} className={className} />
            </label>
            <label className="text-xs text-slate-400">Primary sport
              <select value={sport} onChange={(event) => setSport(event.target.value as HostSport)} className={className}>
                <option value="soccer">Soccer</option>
                <option value="basketball">Basketball</option>
                <option value="volleyball">Volleyball</option>
              </select>
            </label>
          </div>
          <button type="submit" disabled={busy === 'setup'} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">
            {busy === 'setup' ? 'Saving…' : 'Save organizer details'}
          </button>
        </form>
      ) : !league ? (
        <>
        {profile.setupCode && (
          <p className="rounded-xl border border-white/10 bg-[#111821] p-3 text-xs text-slate-400">
            Organizer setup complete · host code <strong className="font-mono text-white">{profile.setupCode}</strong>
          </p>
        )}
        <form onSubmit={(event) => void handleCreateLeague(event)} className="space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div>
            <h2 className="font-display text-xl font-bold text-white">Create your public league page</h2>
            <p className="mt-1 text-sm text-slate-400">Add the league information and the website where players can register or pay.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-400">League name
              <input required maxLength={100} value={leagueTitle} onChange={(event) => setLeagueTitle(event.target.value)} className={className} />
            </label>
            <label className="text-xs text-slate-400">City
              <input required maxLength={100} value={leagueCity} onChange={(event) => setLeagueCity(event.target.value)} className={className} />
            </label>
            <label className="text-xs text-slate-400">Venue / field
              <input required maxLength={120} value={venueName} onChange={(event) => setVenueName(event.target.value)} className={className} />
            </label>
            <label className="text-xs text-slate-400">Sport
              <select value={sport} onChange={(event) => setSport(event.target.value as HostSport)} className={className}>
                <option value="soccer">Soccer</option>
                <option value="basketball">Basketball</option>
                <option value="volleyball">Volleyball</option>
              </select>
            </label>
            <label className="text-xs text-slate-400 sm:col-span-2">League details
              <textarea maxLength={2000} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} className={className} />
            </label>
            <label className="text-xs text-slate-400 sm:col-span-2">External registration / payment website
              <input required type="url" maxLength={2048} value={registrationUrl} onChange={(event) => setRegistrationUrl(event.target.value)} placeholder="https://your-league.example/register" className={className} />
            </label>
          </div>
          <button type="submit" disabled={busy === 'league'} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">
            {busy === 'league' ? 'Creating page…' : 'Create league page'}
          </button>
        </form>
        </>
      ) : (
        <>
          <form onSubmit={(event) => void handleSaveLeagueDetails(event)} className="space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5">
            <div>
              <h2 className="font-display text-xl font-bold text-white">League page details</h2>
              <p className="mt-1 text-sm text-slate-400">The registration button on public schedules sends players to this website.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-400">League name
                <input required maxLength={100} value={leagueTitle} onChange={(event) => setLeagueTitle(event.target.value)} className={className} />
              </label>
              <label className="text-xs text-slate-400">City
                <input required maxLength={100} value={leagueCity} onChange={(event) => setLeagueCity(event.target.value)} className={className} />
              </label>
              <label className="text-xs text-slate-400 sm:col-span-2">Venue / field
                <input required maxLength={120} value={venueName} onChange={(event) => setVenueName(event.target.value)} className={className} />
              </label>
              <label className="text-xs text-slate-400 sm:col-span-2">League details
                <textarea maxLength={2000} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} className={className} />
              </label>
              <label className="text-xs text-slate-400 sm:col-span-2">External registration / payment website
                <input required type="url" maxLength={2048} value={registrationUrl} onChange={(event) => setRegistrationUrl(event.target.value)} className={className} />
              </label>
            </div>
            <button type="submit" disabled={busy === 'details'} className="min-h-10 rounded-lg border border-emerald-300/30 px-4 py-2 text-sm font-semibold text-emerald-200 disabled:opacity-50">
              {busy === 'details' ? 'Saving…' : 'Save league page'}
            </button>
          </form>

          <form onSubmit={(event) => void handleSaveSchedule(event)} className="space-y-4 rounded-2xl border border-white/10 bg-[#111821] p-5">
            <div>
              <h2 className="font-display text-xl font-bold text-white">Upload / update schedule</h2>
              <p className="mt-1 text-sm text-slate-400">Enter fixtures below. Saving replaces the published schedule with these fixtures.</p>
            </div>
            <div className="space-y-3">
              {scheduleDrafts.map((fixture, index) => (
                <div key={index} className="grid gap-2 rounded-xl border border-white/10 bg-[#090D12] p-3 sm:grid-cols-6">
                  <label className="text-xs text-slate-400">Week
                    <input required type="number" min="1" max="1000" value={fixture.week} onChange={(event) => updateScheduleDraft(index, 'week', event.target.value)} className={className} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">Home team
                    <input required maxLength={100} value={fixture.homeTeamName} onChange={(event) => updateScheduleDraft(index, 'homeTeamName', event.target.value)} className={className} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">Away team
                    <input required maxLength={100} value={fixture.awayTeamName} onChange={(event) => updateScheduleDraft(index, 'awayTeamName', event.target.value)} className={className} />
                  </label>
                  <button type="button" disabled={scheduleDrafts.length === 1} onClick={() => setScheduleDrafts((current) => current.filter((_, rowIndex) => rowIndex !== index))} aria-label={`Remove fixture ${index + 1}`} className="mt-4 inline-flex min-h-10 items-center justify-center rounded-lg border border-rose-300/20 text-rose-200 disabled:opacity-40">
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <label className="text-xs text-slate-400 sm:col-span-2">Date
                    <input required type="date" value={fixture.scheduledDate} onChange={(event) => updateScheduleDraft(index, 'scheduledDate', event.target.value)} className={className} />
                  </label>
                  <label className="text-xs text-slate-400">Kickoff time
                    <input required type="time" value={fixture.scheduledTime} onChange={(event) => updateScheduleDraft(index, 'scheduledTime', event.target.value)} className={className} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">Field
                    <input required maxLength={60} value={fixture.fieldNumber} onChange={(event) => updateScheduleDraft(index, 'fieldNumber', event.target.value)} className={className} />
                  </label>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={scheduleDrafts.length >= 500} onClick={() => setScheduleDrafts((current) => [...current, emptyScheduleDraft()])} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                <Plus className="h-4 w-4" /> Add fixture
              </button>
              <button type="submit" disabled={busy === 'schedule'} className="min-h-10 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">
                {busy === 'schedule' ? 'Publishing…' : 'Publish schedule'}
              </button>
            </div>
            {leagueMatches.length > 0 && (
              <p className="text-xs text-slate-400">{leagueMatches.length} fixtures currently published.</p>
            )}
          </form>
        </>
      )}

      {feedback && <p role="status" className="rounded-lg border border-white/10 bg-[#111821] p-3 text-sm text-slate-200">{feedback}</p>}
      <a
        href={league ? `/public-schedules?league=${encodeURIComponent(league.id)}` : '/public-schedules'}
        className="inline-flex min-h-10 items-center text-sm font-semibold text-emerald-300 hover:text-emerald-200"
      >
        {league ? 'View / share your league schedule page' : 'View public schedules'}
      </a>
      <button type="button" onClick={onBrowseLeagues} className="ml-4 text-sm text-slate-400 hover:text-white">
        Browse leagues
      </button>
    </main>
  );
};
