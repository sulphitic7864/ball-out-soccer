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

export function CommunityPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { Megaphone, StandardModal, communityBusy, communityPostingMode, communityPosts, communityRetentionDays, db, handleResetCommunity, handleSaveCommunitySettings, section, setCommunityPostingMode, setCommunityRetentionDays, useState } = scope;
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [retentionConfirmOpen, setRetentionConfirmOpen] = useState(false);
  const saveSettings = () => {
    if (communityRetentionDays > 0 && communityRetentionDays !== (db.communityRetentionDays ?? 0)) {
      setRetentionConfirmOpen(true);
      return;
    }
    void handleSaveCommunitySettings();
  };
  return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Megaphone className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-2xl font-bold text-white">Ball Out Community</h2>
            </div>
            <p className="text-sm text-slate-400">
              Community polls and messages stay global and remain visible even when there are no active leagues.
              Clubhouse polls are managed separately.
            </p>
            <button type="button" onClick={() => setSettingsModalOpen(true)} className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400">
              Edit Community Settings
            </button>
          </section>
          <StandardModal
            open={settingsModalOpen}
            title="Edit Community Settings"
            description="Configure who can publish and how long Community content is retained."
            onClose={() => setSettingsModalOpen(false)}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSettingsModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 hover:bg-white/5">Cancel</button>
                <button type="button" disabled={communityBusy} onClick={saveSettings} className="min-h-10 rounded-lg bg-emerald-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-50">
                  {communityBusy ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            }
          >
          <div className="space-y-5">
            <div>
              <label htmlFor="community-posting-mode" className="mb-1.5 block text-xs font-semibold text-slate-300">
                Who can publish Community posts and pictures?
              </label>
              <select
                id="community-posting-mode"
                value={communityPostingMode}
                onChange={(event) =>
                  setCommunityPostingMode(event.target.value === 'admin-only' ? 'admin-only' : 'everyone')
                }
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
              >
                <option value="everyone">Everyone can post</option>
                <option value="admin-only">Administrators only</option>
              </select>
              <p className="mt-2 text-xs text-slate-500">
                When set to administrators only, non-admins can still read posts and participate in polls and replies.
              </p>
            </div>
            <div>
              <label htmlFor="community-retention" className="mb-1.5 block text-xs font-semibold text-slate-300">
                Community message and poll retention
              </label>
              <select
                id="community-retention"
                value={communityRetentionDays}
                onChange={(event) =>
                  setCommunityRetentionDays(
                    event.target.value === '7' ? 7 : event.target.value === '14' ? 14 : 0
                  )
                }
                className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-sm text-white"
              >
                <option value={0}>Never automatically delete</option>
                <option value={7}>Delete after 1 week</option>
                <option value={14}>Delete after 2 weeks</option>
              </select>
              <p className="mt-2 text-xs text-slate-500">
                Older Community posts and polls are removed when Community data is loaded or new content is posted.
                Saving a shorter retention period also removes content that has already expired.
              </p>
            </div>
          </div>
          </StandardModal>

          <section className="rounded-2xl border border-rose-400/20 bg-[#111821] p-6 space-y-5">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Reset Community</h2>
              <p className="mt-2 text-sm text-slate-400">
                Permanently remove all Community messages, polls, replies, and reactions. Clubhouse polls are not affected.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#090D12] p-4">
              <div className="text-sm font-semibold text-white">
                {communityPosts.length} Community item{communityPosts.length === 1 ? '' : 's'}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                This reset cannot be undone. A confirmation will be required before anything is deleted.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResetModalOpen(true)}
              disabled={communityBusy || communityPosts.length === 0}
              className="min-h-11 rounded-lg border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
            >
              Reset Community Messages &amp; Polls
            </button>
          </section>
          <StandardModal
            open={resetModalOpen}
            title="Reset Community?"
            description="This permanently removes Community messages, polls, replies, and reactions."
            onClose={() => setResetModalOpen(false)}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" disabled={communityBusy} onClick={() => setResetModalOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
                <button type="button" disabled={communityBusy || communityPosts.length === 0} onClick={() => {
                  setResetModalOpen(false);
                  void handleResetCommunity();
                }} className="min-h-10 rounded-lg bg-rose-500 px-4 text-xs font-bold text-white disabled:opacity-50">
                  {communityBusy ? 'Resetting…' : 'Reset Community'}
                </button>
              </div>
            }
          >
            <p className="text-sm text-slate-300">Delete all {communityPosts.length} Community items? Clubhouse polls will not be affected. This action cannot be undone.</p>
          </StandardModal>
          <StandardModal
            open={retentionConfirmOpen}
            title="Apply retention policy?"
            description="Expired Community content will be permanently deleted."
            onClose={() => setRetentionConfirmOpen(false)}
            footer={
              <div className="flex justify-end gap-2">
                <button type="button" disabled={communityBusy} onClick={() => setRetentionConfirmOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-xs font-semibold text-slate-300 disabled:opacity-50">Cancel</button>
                <button type="button" disabled={communityBusy} onClick={() => {
                  setRetentionConfirmOpen(false);
                  void handleSaveCommunitySettings();
                }} className="min-h-10 rounded-lg bg-rose-500 px-4 text-xs font-bold text-white disabled:opacity-50">
                  {communityBusy ? 'Saving…' : 'Apply and Save'}
                </button>
              </div>
            }
          >
            <p className="text-sm text-slate-300">Apply the {communityRetentionDays}-day retention period? Messages and polls older than this will be removed. Clubhouse polls are not affected.</p>
          </StandardModal>
        </div>
  );
}
