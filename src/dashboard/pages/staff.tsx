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

export function StaffPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Handshake, Lock, StandardModal, UserPlus, account, adminSecurityBusy, adminSecurityMessage, confirmOwnAdminPassword, currentAdminPassword, db, handleChangeAdminPassword, handleGrantAdminAccess, newAdminEmail, newAdminName, newAdminPassword, newOwnAdminPassword, onDatabaseUpdate, ptCategory, ptName, ptTagline, ptUrl, section, setConfirmOwnAdminPassword, setCurrentAdminPassword, setNewAdminEmail, setNewAdminName, setNewAdminPassword, setNewOwnAdminPassword, setPtCategory, setPtName, setPtTagline, setPtUrl, setStaffEmail, setStaffName, setStaffPerms, setStaffRole, setStatusMsg, staffEmail, staffName, staffPerms, staffRole, useState } = scope;
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [partnerModalOpen, setPartnerModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: 'staff-remove'; id: string; name: string }
    | { kind: 'partner-approve' | 'partner-delete'; id: string; name: string }
    | null
  >(null);
  const [actionBusy, setActionBusy] = useState(false);

  const confirmPendingAction = async () => {
    if (!pendingAction || actionBusy) return;
    const action = pendingAction;
    setActionBusy(true);
    try {
      const response = await fetch(
        action.kind === 'staff-remove'
          ? `/api/staff/${action.id}`
          : `/api/partners/${action.id}`,
        action.kind === 'partner-approve'
          ? {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'Approved' }),
            }
          : { method: 'DELETE' }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not complete this action.');
      onDatabaseUpdate(data);
      setStatusMsg(
        action.kind === 'staff-remove'
          ? `${action.name} removed from staff.`
          : action.kind === 'partner-approve'
            ? `${action.name} approved.`
            : `${action.name} deleted.`
      );
      setPendingAction(null);
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Could not complete this action.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
      <>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="lg:col-span-2">
            <button type="button" onClick={() => setAccessModalOpen(true)} className="min-h-11 rounded-lg border border-emerald-400/25 bg-[#111821] px-4 text-sm font-semibold text-emerald-200 hover:bg-emerald-500/10">
              Admin Access &amp; Passwords
            </button>
          </div>
          <StandardModal
            open={accessModalOpen}
            title="Admin Access & Passwords"
            description="Manage administrator access and account provisioning."
            size="wide"
            onClose={() => setAccessModalOpen(false)}
            footer={
              <div className="flex justify-end">
                <button type="button" onClick={() => setAccessModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5">
                  Close
                </button>
              </div>
            }
          >
          <section className="space-y-5">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-emerald-400" />
              <div>
                <h2 className="font-display text-xl font-bold text-white">Admin Access & Passwords</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Manage your password or provision an admin account. Passwords are stored as secure hashes.
         </p>
              </div>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <form onSubmit={handleChangeAdminPassword} className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
                <h3 className="text-sm font-semibold text-white">Change your admin password</h3>
                <input
                  type="password"
                  required
                  maxLength={128}
                  autoComplete="current-password"
                  placeholder="Current dedicated admin password"
                  aria-label="Current dedicated admin password"
                  value={currentAdminPassword}
                  onChange={(event) => setCurrentAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="New password (12–128 characters)"
                  aria-label="New admin password"
                  value={newOwnAdminPassword}
                  onChange={(event) => setNewOwnAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Confirm new password"
                  aria-label="Confirm new admin password"
                  value={confirmOwnAdminPassword}
                  onChange={(event) => setConfirmOwnAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <button
                  type="submit"
                  disabled={adminSecurityBusy}
                  className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                >
                  Change Password
                </button>
              </form>

              <form onSubmit={handleGrantAdminAccess} className="space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-4">
                <h3 className="text-sm font-semibold text-white">Provision a Super Admin</h3>
                <input
                  type="text"
                  required
                  maxLength={100}
                  autoComplete="name"
                  placeholder="Full name"
                  aria-label="New administrator name"
                  value={newAdminName}
                  onChange={(event) => setNewAdminName(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  placeholder="Email address"
                  aria-label="New administrator email"
                  value={newAdminEmail}
                  onChange={(event) => setNewAdminEmail(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Initial password (12–128 characters)"
                  aria-label="Initial password for new administrator"
                  value={newAdminPassword}
                  onChange={(event) => setNewAdminPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2.5 text-sm text-white"
                />
                <p className="text-xs text-slate-400">
                  This creates or promotes the account to site-owner access in the user table, resets its password, and signs out its other sessions.
                </p>
                <button
                  type="submit"
                  disabled={adminSecurityBusy}
                  className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
                >
                  Provision Super Admin
                </button>
              </form>
            </div>
            {adminSecurityMessage && (
              <p role="status" className="rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-sm text-slate-200">
                {adminSecurityMessage}
              </p>
            )}
          </section>
          </StandardModal>

          {/* Staff & Roles */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Staff, COO & Role Invite Manager
              </h2>
            </div>

            <button type="button" onClick={() => setStaffModalOpen(true)} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-slate-950">
              Generate Staff Invite
            </button>
            <StandardModal
              open={staffModalOpen}
              title="Generate Staff Invite"
              description="Create an invite for a staff member and assign their role."
              onClose={() => setStaffModalOpen(false)}
              footer={
                <div className="flex justify-end">
                  <button type="button" onClick={() => setStaffModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5">Close</button>
                </div>
              }
            >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await fetch('/api/staff', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: staffName,
                    email: staffEmail,
                    role: staffRole,
                    permissions: staffPerms.split(',').map((s) => s.trim()).filter(Boolean),
                  }),
                });
                if (res.ok) {
                  onDatabaseUpdate(await res.json());
                  setStaffName('');
                  setStaffEmail('');
                  setStatusMsg('Staff invite generated.');
                  setStaffModalOpen(false);
                }
              }}
              className="space-y-2.5 rounded-xl border border-white/10 bg-[#090D12] p-4"
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Staff Name"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
                <input
                  type="email"
                  required
                  placeholder="Email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as StaffMember['role'])}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                >
                  <option value="COO">COO (Chief Operating Officer)</option>
                  <option value="League Manager">League Manager</option>
                  <option value="Referee / Scorekeeper">Referee / Scorekeeper</option>
                  <option value="Worker / Field Staff">Worker / Field Staff</option>
                  <option value="Founder / Super Admin">Founder / Super Admin</option>
                </select>
                <input
                  type="text"
                  placeholder="Permissions (comma-separated)"
                  value={staffPerms}
                  onChange={(e) => setStaffPerms(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[38px] rounded-lg bg-emerald-500 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Generate Staff Invite Link
              </button>
            </form>
            </StandardModal>

            <div className="divide-y divide-white/10">
              {db.staff.map((st) => (
                <div key={st.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">
                      {st.name} <span className="text-emerald-400">· {st.role}</span>
                    </div>
                    <div className="text-slate-400">
                      {st.permissions.join(' · ')} · Invite: <span className="font-mono text-amber-300">{st.inviteCode}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingAction({ kind: 'staff-remove', id: st.id, name: st.name })}
                    className="text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Partners & Sponsors Manager */}
          <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Handshake className="h-5 w-5 text-amber-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Partners & Sponsors Manager
              </h2>
            </div>

            <button type="button" onClick={() => setPartnerModalOpen(true)} className="min-h-10 rounded-lg bg-amber-400 px-4 text-xs font-semibold text-slate-950">
              Add Approved Sponsor
            </button>
            <StandardModal
              open={partnerModalOpen}
              title="Add Approved Sponsor"
              description="Add a partner or sponsor to the public listings."
              onClose={() => setPartnerModalOpen(false)}
              footer={
                <div className="flex justify-end">
                  <button type="button" onClick={() => setPartnerModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5">Close</button>
                </div>
              }
            >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await fetch('/api/partners', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: ptName,
                    category: ptCategory,
                    tagline: ptTagline,
                    promoUrl: ptUrl || 'https://example.com',
                    status: 'Approved',
                  }),
                });
                if (res.ok) {
                  onDatabaseUpdate(await res.json());
                  setPtName('');
                  setPtTagline('');
                  setPtUrl('');
                  setPartnerModalOpen(false);
                }
              }}
              className="space-y-2.5 rounded-xl border border-white/10 bg-[#090D12] p-4"
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Sponsor / Venue Name"
                  value={ptName}
                  onChange={(e) => setPtName(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                />
                <select
                  value={ptCategory}
                  onChange={(e) => setPtCategory(e.target.value as Partner['category'])}
                  className="rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                >
                  <option value="Local Sponsor">Local Sponsor</option>
                  <option value="Turf Venue">Turf Venue</option>
                  <option value="Equipment & Apparel">Equipment & Apparel</option>
                  <option value="Media Partner">Media Partner</option>
                </select>
              </div>
              <input
                type="text"
                required
                placeholder="Offer / Description"
                value={ptTagline}
                onChange={(e) => setPtTagline(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                className="w-full min-h-[38px] rounded-lg bg-amber-400 text-xs font-semibold text-slate-950 cursor-pointer"
              >
                Add Approved Sponsor
              </button>
            </form>
            </StandardModal>

            <div className="divide-y divide-white/10">
              {db.partners.map((pt) => (
                <div key={pt.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">
                      {pt.name}{' '}
                      <span className={pt.status === 'Approved' ? 'text-emerald-400' : 'text-amber-400'}>
                        ({pt.status})
                      </span>
                    </div>
                    <div className="text-slate-400">{pt.tagline}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {pt.status === 'Pending' && (
                      <button
                        type="button"
                        onClick={() => setPendingAction({ kind: 'partner-approve', id: pt.id, name: pt.name })}
                        className="rounded bg-emerald-500 px-2 py-1 text-[11px] font-semibold text-slate-950 cursor-pointer"
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingAction({ kind: 'partner-delete', id: pt.id, name: pt.name })}
                      className="text-rose-400 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <StandardModal
          open={pendingAction !== null}
          title={pendingAction?.kind === 'partner-approve' ? 'Approve partner?' : pendingAction?.kind === 'staff-remove' ? 'Remove staff member?' : 'Delete partner?'}
          description="Confirm this action before it is applied."
          onClose={() => {
            if (!actionBusy) setPendingAction(null);
          }}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" disabled={actionBusy} onClick={() => setPendingAction(null)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={actionBusy} onClick={() => void confirmPendingAction()} className={`min-h-10 rounded-lg px-4 text-xs font-bold disabled:opacity-50 ${pendingAction?.kind === 'partner-approve' ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500 text-white'}`}>
                {actionBusy ? 'Working…' : pendingAction?.kind === 'partner-approve' ? 'Approve' : pendingAction?.kind === 'staff-remove' ? 'Remove' : 'Delete'}
              </button>
            </div>
          }
        >
          {pendingAction && <p className="text-sm text-slate-300">{pendingAction.kind === 'partner-approve' ? 'Approve' : pendingAction.kind === 'staff-remove' ? 'Remove' : 'Permanently delete'} <strong className="text-white">{pendingAction.name}</strong>{pendingAction.kind === 'staff-remove' ? '? Their invite will no longer be valid.' : pendingAction.kind === 'partner-delete' ? ' from sponsors and partners? This cannot be undone.' : ' as a public partner?'}</p>}
        </StandardModal>
      </>
  );
}
