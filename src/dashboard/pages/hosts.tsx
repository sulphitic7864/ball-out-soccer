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
import { SupportDeskPanel } from '../../components/SupportDeskPanel.tsx';

export function HostsPage({ scope }: { scope: AdminDashboardPageScope }) {
  const { PlatformHostManagement, db, onDatabaseUpdate } = scope;
  return (
    <div className="space-y-6">
      <PlatformHostManagement />
      <SupportDeskPanel mode="platform" db={db} onDatabaseUpdate={onDatabaseUpdate} />
    </div>
  );
}
