import { useState } from 'react';
import type { LeagueDatabase } from '../../types.ts';
import type { AdminDashboardPageScope } from '../useAdminDashboardState.tsx';

export function SponsorManagementPage({ scope }: { scope: AdminDashboardPageScope }) {
  const [message, setMessage] = useState('');

  const updatePartner = async (partnerId: string, method: 'PATCH' | 'DELETE') => {
    setMessage('');
    try {
      const response = await fetch(`/api/partners/${partnerId}`, {
        method,
        headers: method === 'PATCH' ? { 'Content-Type': 'application/json' } : undefined,
        body: method === 'PATCH' ? JSON.stringify({ status: 'Approved' }) : undefined,
      });
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        throw new Error(result.error || 'Could not update this partner.');
      }

      scope.onDatabaseUpdate((await response.json()) as LeagueDatabase);
      setMessage(method === 'PATCH' ? 'Partner approved.' : 'Partner removed.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update this partner.');
    }
  };

  return (
    <section className="space-y-5 rounded-2xl border border-white/10 bg-[#111821] p-6">
      <header>
        <h2 className="font-display text-xl font-bold text-white">Sponsors &amp; Partners</h2>
        <p className="mt-1 text-sm text-slate-400">
          Review partner submissions before they appear publicly.
        </p>
      </header>

      {message && (
        <p role="status" className="rounded-lg border border-white/10 bg-[#090D12] p-3 text-sm text-slate-300">
          {message}
        </p>
      )}

      {scope.db.partners.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-[#090D12] p-4 text-sm text-slate-400">
          No sponsor or partner submissions yet.
        </p>
      ) : (
        <div className="divide-y divide-white/10">
          {scope.db.partners.map((partner) => (
            <article
              key={partner.id}
              className="flex flex-wrap items-center justify-between gap-4 py-4"
            >
              <div className="min-w-0">
                <h3 className="font-semibold text-white">{partner.name}</h3>
                <p className="mt-1 text-sm text-slate-400">
                  {partner.category} · {partner.tagline}
                </p>
                <p className={`mt-1 text-xs ${partner.status === 'Approved' ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {partner.status}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {partner.status === 'Pending' && (
                  <button
                    type="button"
                    onClick={() => void updatePartner(partner.id, 'PATCH')}
                    className="min-h-9 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    Approve
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void updatePartner(partner.id, 'DELETE')}
                  className="min-h-9 rounded-lg border border-rose-400/30 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/10"
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
