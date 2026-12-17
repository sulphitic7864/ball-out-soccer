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
  const { Megaphone, Save, communityBusy, communityPostingMode, communityPosts, communityRetentionDays, handleResetCommunity, handleSaveCommunitySettings, section, setCommunityPostingMode, setCommunityRetentionDays } = scope;
  return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveCommunitySettings}
            className="rounded-2xl border border-white/10 bg-[#111821] p-6 space-
y-5"
          >
            <div className="flex items-center gap-2">
              <Megaphone className="h-5 w-5 text-emerald-400" />
              <h2 className="font-display text-2xl font-bold text-white">Ball Out Community</h2>
            </div>
            <p className="text-sm text-slate-400">
              Community polls and messages stay global and remain visible even when there are no active leagues.
              Clubhouse polls are managed separately.
            </p>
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
            <button
              type="submit"
              disabled={communityBusy}
              className="min-h-11 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
            >
              {communityBusy ? 'Saving…' : 'Save Community Settings'}
            </button>
          </form>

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
              onClick={() => void handleResetCommunity()}
              disabled={communityBusy || communityPosts.length === 0}
              className="min-h-11 rounded-lg border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
            >
              Reset Community Messages &amp; Polls
            </button>
          </section>
        </div>
  );
}
