import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Copy, LogOut, Printer, Save, ShieldCheck, Upload, UserPlus } from 'lucide-react';
import type { League, Match, Player, Team } from '../types.ts';
import { computeStandings } from '../utils/leagueHelpers.ts';

interface LeagueManagerPortalProps {
  onDatabaseUpdate: (db: import('../types.ts').LeagueDatabase) => void;
}

interface ManagerPortalData {
  manager: { email: string; leagueId: string };
  league: League;
  teams: Team[];
  players: Player[];
  matches: Match[];
}

function parseKickoff(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!parsed) return null;
  let hour = Number(parsed[1]);
  const minute = Number(parsed[2]);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const period = parsed[3].toUpperCase();
  if (period === 'PM' && hour < 12) hour += 12;
  if (period === 'AM' && hour === 12) hour = 0;
  const kickoff = new Date(`${date}T00:00:00`);
  kickoff.setHours(hour, minute, 0, 0);
  return Number.isNaN(kickoff.getTime()) ? null : kickoff;
}

function downloadCalendarEvent(match: Match, durationMinutes: number): void {
  const start = parseKickoff(match.scheduledDate, match.scheduledTime);
  if (!start) return;
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const formatDate = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const escapeIcs = (value: string) => value.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n');
  const title = `${match.homeTeamName} vs ${match.awayTeamName}`;
  const content = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ball Out Soccer//League Manager//EN',
    'BEGIN:VEVENT',
    `UID:${match.id}@balloutsoccer`,
    `DTSTAMP:${formatDate(new Date())}`,
    `DTSTART:${formatDate(start)}`,
    `DTEND:${formatDate(end)}`,
    `SUMMARY:${escapeIcs(title)}`,
    `LOCATION:${escapeIcs(`${match.fieldNumber} · ${match.scheduledDate}`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${match.id}.ics`;
  link.click();
  URL.revokeObjectURL(url);
}

function parseRosterCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
      }
    } else if (character === '"' && value.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(value.trim());
      value = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && content[index + 1] === '\n') index += 1;
      row.push(value.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      value = '';
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error('The CSV file contains an unclosed quoted field.');
  row.push(value.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

export const LeagueManagerPortal: React.FC<LeagueManagerPortalProps> = ({ onDatabaseUpdate }) => {
  const [email, setEmail] = useState('');
  const [leagueId, setLeagueId] = useState(() => new URLSearchParams(window.location.search).get('leagueId') || '');
  const [credential, setCredential] = useState('');
  const [token, setToken] = useState('');
  const [portal, setPortal] = useState<ManagerPortalData | null>(null);
  const [busy, setBusy] = useState(false);
  const [workingId, setWorkingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [playerDraft, setPlayerDraft] = useState({
    teamId: '',
    name: '',
    email: '',
    gender: 'Male' as 'Male' | 'Female',
    position: 'MID' as Player['position'],
  });
  const [rosterCsvFile, setRosterCsvFile] = useState<File | null>(null);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, { home: string; away: string }>>({});
  const [registrationLinkCopied, setRegistrationLinkCopied] = useState(false);

  const loadManagerState = async (sessionToken: string, managedLeagueId: string) => {
    const response = await fetch(`/api/league-manager/${encodeURIComponent(managedLeagueId)}/state`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load your league workspace.');
    setPortal(result as ManagerPortalData);
    setLeagueId(managedLeagueId);
    setPlayerDraft((current) => ({
      ...current,
      teamId: current.teamId || result.teams[0]?.id || '',
    }));
  };

  useEffect(() => {
    const savedToken = sessionStorage.getItem('leagueManagerToken') || '';
    const savedLeagueId =
      new URLSearchParams(window.location.search).get('leagueId') ||
      sessionStorage.getItem('leagueManagerLeagueId') ||
      '';
    if (!savedToken || !savedLeagueId) return;
    setToken(savedToken);
    setLeagueId(savedLeagueId);
    void loadManagerState(savedToken, savedLeagueId).catch((loadError: unknown) => {
      sessionStorage.removeItem('leagueManagerToken');
      sessionStorage.removeItem('leagueManagerLeagueId');
      setToken('');
      setError(loadError instanceof Error ? loadError.message : 'Your manager session is no longer active.');
    });
  }, []);

  const standings = useMemo(
    () => portal ? computeStandings(portal.league.id, portal.teams, portal.matches) : [],
    [portal]
  );
  const schedule = useMemo(
    () => portal
      ? [...portal.matches].sort((a, b) =>
          a.scheduledDate.localeCompare(b.scheduledDate) || a.scheduledTime.localeCompare(b.scheduledTime)
        )
      : [],
    [portal]
  );
  const captainRegistrationUrl = portal
    ? `${window.location.origin}/?register=${encodeURIComponent(portal.league.id)}`
    : '';

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/league-manager/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, leagueId, credential }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not sign in.');
      sessionStorage.setItem('leagueManagerToken', result.token);
      sessionStorage.setItem('leagueManagerLeagueId', result.manager.leagueId);
      setToken(result.token);
      await loadManagerState(result.token, result.manager.leagueId);
      setCredential('');
    } catch (signInError) {
      setError(signInError instanceof Error ? signInError.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    try {
      await fetch('/api/league-manager/sign-out', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } finally {
      sessionStorage.removeItem('leagueManagerToken');
      sessionStorage.removeItem('leagueManagerLeagueId');
      setPortal(null);
      setToken('');
    }
  };

  const addPlayer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!portal) return;
    setWorkingId('roster');
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/league-manager/${encodeURIComponent(portal.league.id)}/rosters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(playerDraft),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not add the player.');
      setPortal((current) => current ? { ...current, players: result.players, teams: result.teams } : current);
      setPlayerDraft((current) => ({ ...current, name: '', email: '' }));
      setNotice(`${result.player.name} was added. Registration remains pending until payment and waiver are completed.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not add the player.');
    } finally {
      setWorkingId('');
    }
  };

  const importRosterCsv = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!portal || !rosterCsvFile || !playerDraft.teamId) return;
    setWorkingId('csv');
    setError('');
    setNotice('');
    try {
      const rows = parseRosterCsv(await rosterCsvFile.text());
      if (rows.length < 2) throw new Error('Add a header row and at least one player row to the CSV.');
      const header = rows[0].map((cell, index) =>
        (index === 0 ? cell.replace(/^\uFEFF/, '') : cell).trim().toLowerCase()
      );
      const requiredHeaders = ['name', 'email', 'gender', 'position'];
      const columns = requiredHeaders.map((name) => header.indexOf(name));
      if (columns.some((index) => index < 0)) {
        throw new Error('CSV headers must include name, email, gender, and position.');
      }
      const players = rows.slice(1).map((cells) => ({
        name: cells[columns[0]] || '',
        email: cells[columns[1]] || '',
        gender: cells[columns[2]] || '',
        position: cells[columns[3]] || '',
      }));
      const response = await fetch(`/api/league-manager/${encodeURIComponent(portal.league.id)}/rosters/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ teamId: playerDraft.teamId, players }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not import the roster CSV.');
      setPortal((current) => current ? { ...current, players: result.players, teams: result.teams } : current);
      setRosterCsvFile(null);
      setNotice(`${result.importedCount} players were imported. Registration remains pending until payment and waivers are completed.`);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Could not import the roster CSV.');
    } finally {
      setWorkingId('');
    }
  };

  const copyCaptainRegistrationLink = async () => {
    if (!portal) return;
    const registrationUrl = new URL(window.location.origin);
    registrationUrl.searchParams.set('register', portal.league.id);
    try {
      await navigator.clipboard.writeText(registrationUrl.toString());
      setRegistrationLinkCopied(true);
      setNotice('Captain registration link copied. Share it with the team captain.');
      setError('');
    } catch {
      setError('Clipboard access is unavailable. Select and copy the registration link shown below.');
      setRegistrationLinkCopied(false);
    }
  };

  const saveScore = async (match: Match) => {
    if (!portal) return;
    const draft = scoreDrafts[match.id] || {
      home: match.homeScore === null ? '' : String(match.homeScore),
      away: match.awayScore === null ? '' : String(match.awayScore),
    };
    setWorkingId(match.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch(
        `/api/league-manager/${encodeURIComponent(portal.league.id)}/matches/${encodeURIComponent(match.id)}/result`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ homeScore: Number(draft.home), awayScore: Number(draft.away) }),
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save this score.');
      if (result.db) onDatabaseUpdate(result.db);
      await loadManagerState(token, portal.league.id);
      setScoreDrafts((current) => {
        const next = { ...current };
        delete next[match.id];
        return next;
      });
      setNotice(result.message || 'Score saved and standings updated.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save this score.');
    } finally {
      setWorkingId('');
    }
  };

  if (!portal) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#090D12] px-4 py-10 text-slate-100">
        <form onSubmit={signIn} className="w-full max-w-md space-y-5 rounded-2xl border border-white/10 bg-[#111821] p-6 sm:p-8">
          <div className="text-center">
            <ShieldCheck className="mx-auto h-9 w-9 text-emerald-400" aria-hidden="true" />
            <h1 className="mt-3 font-display text-2xl font-bold text-white">League Manager Sign In</h1>
            <p className="mt-1 text-sm text-slate-400">Use the access code emailed to you or the temporary password from the administrator.</p>
          </div>
          <label className="block text-xs text-slate-300">
            League ID
            <input
              required
              value={leagueId}
              onChange={(event) => setLeagueId(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Invited email
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Manager code or password
            <input
              required
              type="password"
              autoComplete="current-password"
              value={credential}
              onChange={(event) => setCredential(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-white"
            />
          </label>
          {error && <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
          <button type="submit" disabled={busy} className="min-h-11 w-full rounded-lg bg-emerald-500 px-4 text-sm font-bold text-slate-950 disabled:opacity-50">
            {busy ? 'Signing in…' : 'Sign in to season'}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#090D12] px-4 py-6 text-slate-100 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-300">League Manager</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white">{portal.league.name}</h1>
            <p className="mt-1 text-xs text-slate-400">Signed in as {portal.manager.email}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => window.print()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-semibold text-slate-200">
              <Printer className="h-4 w-4" aria-hidden="true" /> Print / Save PDF
            </button>
            <button type="button" onClick={() => void signOut()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-semibold text-slate-200">
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
            </button>
          </div>
        </header>

        {error && <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">{notice}</p>}

        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
          <div className="border-b border-white/10 px-5 py-4">
            <h2 className="font-display text-lg font-bold text-white">Live Standings</h2>
            <p className="mt-1 text-xs text-slate-400">Updated automatically when you save a final score.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-[#090D12] text-slate-400">
                <tr>{['#', 'Team', 'GP', 'W', 'D', 'L', 'GD', 'Pts'].map((label) => <th key={label} className="px-4 py-3">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {standings.map((row) => (
                  <tr key={row.teamId}>
                    <td className="px-4 py-3 font-bold text-emerald-300">{row.rank}</td>
                    <td className="px-4 py-3 font-semibold text-white">{row.teamName}</td>
                    <td className="px-4 py-3">{row.gp}</td><td className="px-4 py-3">{row.w}</td>
                    <td className="px-4 py-3">{row.d}</td><td className="px-4 py-3">{row.l}</td>
                    <td className="px-4 py-3">{row.gd}</td><td className="px-4 py-3 font-bold text-white">{row.pts}</td>
                  </tr>
                ))}
                {standings.length === 0 && <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-400">Standings will appear once teams are confirmed.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-white/10 bg-[#111821] p-5">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Captain Registration Link</h2>
            <p className="mt-1 text-xs text-slate-400">Captains can use this link to register a team and enter their roster for this season.</p>
          </div>
          <div className="flex min-w-0 flex-1 items-end gap-2 sm:max-w-xl">
            <input aria-label="Captain registration link" readOnly value={captainRegistrationUrl} onFocus={(event) => event.currentTarget.select()} className="min-h-10 min-w-0 flex-1 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-slate-300" />
            <button type="button" onClick={() => void copyCaptainRegistrationLink()} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-semibold text-slate-200">
              <Copy className="h-4 w-4" aria-hidden="true" /> {registrationLinkCopied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <h2 className="font-display text-lg font-bold text-white">Add Player to Roster</h2>
          <p className="mt-1 text-xs text-slate-400">Players added here remain pending until their registration payment and waiver are complete.</p>
          <form onSubmit={addPlayer} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <select required value={playerDraft.teamId} onChange={(event) => setPlayerDraft({ ...playerDraft, teamId: event.target.value })} className="min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-white">
              <option value="">Select team</option>
              {portal.teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
            <input required maxLength={100} placeholder="Player name" value={playerDraft.name} onChange={(event) => setPlayerDraft({ ...playerDraft, name: event.target.value })} className="min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-white placeholder:text-slate-500" />
            <input required type="email" maxLength={254} placeholder="Email" value={playerDraft.email} onChange={(event) => setPlayerDraft({ ...playerDraft, email: event.target.value })} className="min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-white placeholder:text-slate-500" />
            <select value={playerDraft.gender} onChange={(event) => setPlayerDraft({ ...playerDraft, gender: event.target.value as 'Male' | 'Female' })} className="min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-white">
              <option>Male</option><option>Female</option>
            </select>
            <select value={playerDraft.position} onChange={(event) => setPlayerDraft({ ...playerDraft, position: event.target.value as Player['position'] })} className="min-h-10 rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-white">
              {(['GK', 'DEF', 'MID', 'FWD'] as const).map((position) => <option key={position}>{position}</option>)}
            </select>
            <button type="submit" disabled={workingId !== ''} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 disabled:opacity-50">
              <UserPlus className="h-4 w-4" aria-hidden="true" /> {workingId === 'roster' ? 'Adding…' : 'Add player'}
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <h2 className="font-display text-lg font-bold text-white">Import Roster from CSV</h2>
          <p className="mt-1 text-xs text-slate-400">Use columns named name, email, gender, and position. Imports are validated together before any players are added.</p>
          <form onSubmit={importRosterCsv} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="block min-w-48 text-xs text-slate-300">
              Team
              <select required value={playerDraft.teamId} onChange={(event) => setPlayerDraft({ ...playerDraft, teamId: event.target.value })} className="mt-1 min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 text-xs text-white">
                <option value="">Select team</option>
                {portal.teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select>
            </label>
            <label className="block min-w-56 flex-1 text-xs text-slate-300">
              CSV file
              <input key={rosterCsvFile?.name || 'roster-csv-empty'} required type="file" accept=".csv,text/csv" onChange={(event) => setRosterCsvFile(event.target.files?.[0] || null)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2 text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-white/10 file:px-3 file:py-1 file:text-xs file:text-white" />
            </label>
            <button type="submit" disabled={!rosterCsvFile || workingId !== ''} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">
              <Upload className="h-4 w-4" aria-hidden="true" /> {workingId === 'csv' ? 'Importing…' : 'Import CSV'}
            </button>
          </form>
        </section>

        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#111821]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
            <div>
              <h2 className="font-display text-lg font-bold text-white">Schedule &amp; Scores</h2>
              <p className="mt-1 text-xs text-slate-400">Enter a final score or correct a previous result. Corrected match events are cleared.</p>
            </div>
            <button type="button" onClick={() => window.print()} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-semibold text-slate-200">
              <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
            </button>
          </div>
          <div className="divide-y divide-white/5">
            {schedule.map((match) => {
              const draft = scoreDrafts[match.id] || {
                home: match.homeScore === null ? '' : String(match.homeScore),
                away: match.awayScore === null ? '' : String(match.awayScore),
              };
              return (
                <article key={match.id} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                  <div>
                    <p className="text-sm font-semibold text-white">{match.homeTeamName} <span className="text-slate-500">vs</span> {match.awayTeamName}</p>
                    <p className="mt-1 text-xs text-slate-400">{match.scheduledDate} · {match.scheduledTime} · {match.fieldNumber}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input aria-label={`${match.homeTeamName} score`} type="number" min={0} max={99} value={draft.home} onChange={(event) => setScoreDrafts((current) => ({ ...current, [match.id]: { ...draft, home: event.target.value } }))} className="w-16 rounded-lg border border-white/15 bg-[#090D12] px-2 py-2 text-center text-sm text-white" />
                    <span className="text-slate-500">–</span>
                    <input aria-label={`${match.awayTeamName} score`} type="number" min={0} max={99} value={draft.away} onChange={(event) => setScoreDrafts((current) => ({ ...current, [match.id]: { ...draft, away: event.target.value } }))} className="w-16 rounded-lg border border-white/15 bg-[#090D12] px-2 py-2 text-center text-sm text-white" />
                    <button type="button" disabled={workingId !== '' || draft.home === '' || draft.away === ''} onClick={() => void saveScore(match)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 disabled:opacity-50">
                      <Save className="h-3.5 w-3.5" aria-hidden="true" /> {workingId === match.id ? 'Saving…' : match.status === 'Final' ? 'Update score' : 'Save score'}
                    </button>
                    {match.status === 'Scheduled' && parseKickoff(match.scheduledDate, match.scheduledTime) && (
                      <button type="button" onClick={() => downloadCalendarEvent(match, portal.league.gameDurationMins || 55)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-semibold text-slate-200">
                        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Add to calendar
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {schedule.length === 0 && <p className="p-5 text-xs text-slate-400">No fixtures have been scheduled for this season yet.</p>}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#111821] p-5">
          <h2 className="font-display text-lg font-bold text-white">Team Rosters</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {portal.teams.map((team) => (
              <article key={team.id} className="rounded-xl border border-white/10 bg-[#090D12] p-4">
                <h3 className="text-sm font-semibold text-white">{team.name}</h3>
                <ul className="mt-3 space-y-2 text-xs text-slate-300">
                  {portal.players.filter((player) => player.teamId === team.id).map((player) => (
                    <li key={player.id} className="flex flex-wrap justify-between gap-2">
                      <span>{player.name} · {player.position}</span>
                      <span className="text-slate-500">{player.registrationStatus || 'Pending Payment'}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
};
